//! Dessine une ou deux scènes (l'ancienne et celle qui s'ouvre par-dessus) avec wgpu.
use super::scene::{Genre, Scene};
use wgpu::*;

pub struct Carte {
    #[allow(dead_code)] // doit vivre aussi longtemps que la surface
    pub instance: Instance,
    pub adapter: Adapter,
    pub device: Device,
    queue: Queue,
    pipes: [RenderPipeline; 2],
    mise: [BindGroupLayout; 2],
    ech: Sampler,
    pub format: TextureFormat,
}

/// Une scène dont les images sont sur la carte graphique.
pub struct Active { scene: Scene, blocs: Vec<(Buffer, BindGroup, Option<RenderPipeline>)> }

fn programme(device: &Device, format: TextureFormat, vs: &str, fs: &str, m: &BindGroupLayout) -> RenderPipeline {
    let module = |s: &str, stage| device.create_shader_module(ShaderModuleDescriptor { label: None, source: ShaderSource::Glsl { shader: s.to_owned().into(), stage, defines: &[] } });
    let (v, f) = (module(vs, naga::ShaderStage::Vertex), module(fs, naga::ShaderStage::Fragment));
    let layout = device.create_pipeline_layout(&PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(m)], immediate_size: 0 });
    device.create_render_pipeline(&RenderPipelineDescriptor {
        label: None,
        layout: Some(&layout),
        vertex: VertexState { module: &v, entry_point: Some("main"), compilation_options: Default::default(), buffers: &[] },
        primitive: PrimitiveState { topology: PrimitiveTopology::TriangleStrip, ..Default::default() },
        depth_stencil: None,
        multisample: Default::default(),
        fragment: Some(FragmentState { module: &f, entry_point: Some("main"), compilation_options: Default::default(), targets: &[Some(ColorTargetState { format, blend: Some(BlendState::PREMULTIPLIED_ALPHA_BLENDING), write_mask: ColorWrites::ALL })] }),
        multiview_mask: None,
        cache: None,
    })
}

impl Carte {
    pub fn nouvelle(instance: Instance, surface: &Surface) -> Result<Carte, String> {
        let adapter = pollster::block_on(instance.request_adapter(&RequestAdapterOptions { power_preference: PowerPreference::HighPerformance, compatible_surface: Some(surface), ..Default::default() })).map_err(|e| e.to_string())?;
        let (device, queue) = pollster::block_on(adapter.request_device(&DeviceDescriptor { memory_hints: MemoryHints::MemoryUsage, required_limits: adapter.limits(), ..Default::default() })).map_err(|e| e.to_string())?;
        // format sans correction sRGB : les mélanges se font comme dans la maquette
        let f = surface.get_capabilities(&adapter).formats;
        let format = *f.iter().find(|f| matches!(f, TextureFormat::Bgra8Unorm | TextureFormat::Rgba8Unorm)).or(f.first()).ok_or("aucun format d'écran")?;
        let bloc = BindGroupLayoutEntry { binding: 0, visibility: ShaderStages::VERTEX_FRAGMENT, ty: BindingType::Buffer { ty: BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None };
        let tx = BindGroupLayoutEntry { binding: 1, visibility: ShaderStages::FRAGMENT, ty: BindingType::Texture { sample_type: TextureSampleType::Float { filterable: true }, view_dimension: TextureViewDimension::D2, multisampled: false }, count: None };
        let se = BindGroupLayoutEntry { binding: 2, visibility: ShaderStages::FRAGMENT, ty: BindingType::Sampler(SamplerBindingType::Filtering), count: None };
        let mise = [vec![bloc, tx, se], vec![bloc]].map(|e| device.create_bind_group_layout(&BindGroupLayoutDescriptor { label: None, entries: &e }));
        let pipes = [
            programme(&device, format, include_str!("../../shaders/grain.vert"), include_str!("../../shaders/grain.frag"), &mise[1]),
            programme(&device, format, include_str!("../../shaders/nappe.vert"), include_str!("../../shaders/nappe.frag"), &mise[1]),
        ];
        let ech = device.create_sampler(&SamplerDescriptor { mag_filter: FilterMode::Linear, min_filter: FilterMode::Linear, mipmap_filter: MipmapFilterMode::Linear, ..Default::default() });
        Ok(Carte { instance, adapter, device, queue, pipes, mise, ech, format })
    }

    pub fn active(&self, mut scene: Scene) -> Active {
        let vues: Vec<TextureView> = std::mem::take(&mut scene.images).iter().map(|im| {
            let (w, h, _) = im.niveaux[0];
            let t = self.device.create_texture(&TextureDescriptor {
                label: None,
                size: Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                mip_level_count: im.niveaux.len() as u32,
                sample_count: 1,
                dimension: TextureDimension::D2,
                format: TextureFormat::Rgba8Unorm,
                usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
                view_formats: &[],
            });
            for (i, (w, h, p)) in im.niveaux.iter().enumerate() {
                // par bandes, envoyées une à une : le fond affiché continue d'avancer entre deux
                let bande = (1 << 22) / (w * 4).max(1);
                for (n, b) in p.chunks((bande * w * 4) as usize).enumerate() {
                    self.queue.write_texture(TexelCopyTextureInfo { texture: &t, mip_level: i as u32, origin: Origin3d { x: 0, y: n as u32 * bande, z: 0 }, aspect: TextureAspect::All }, b, TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * 4), rows_per_image: None }, Extent3d { width: *w, height: (b.len() as u32 / (w * 4)).min(*h), depth_or_array_layers: 1 });
                    if b.len() > 1 << 20 { self.queue.submit([]); let _ = self.device.poll(PollType::wait_indefinitely()); }
                }
            }
            t.create_view(&Default::default())
        }).collect();
        let blocs = scene.dessins.iter().map(|d| {
            let u = self.device.create_buffer(&BufferDescriptor { label: None, size: (d.u.len() * 4) as u64, usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST, mapped_at_creation: false });
            let mut e = vec![BindGroupEntry { binding: 0, resource: u.as_entire_binding() }];
            if d.genre == Genre::Image {
                e.push(BindGroupEntry { binding: 1, resource: BindingResource::TextureView(&vues[d.image]) });
                e.push(BindGroupEntry { binding: 2, resource: BindingResource::Sampler(&self.ech) });
            }
            let g = self.device.create_bind_group(&BindGroupDescriptor { label: None, layout: &self.mise[(d.genre != Genre::Image) as usize], entries: &e });
            let p = (d.genre == Genre::Image).then(|| programme(&self.device, self.format, include_str!("../../shaders/plan.vert"), &(include_str!("../../shaders/plan.frag").to_owned() + &d.code), &self.mise[0]));
            (u, g, p)
        }).collect();
        Active { scene, blocs }
    }

    pub fn presente(&self, t: SurfaceTexture) { self.queue.present(t); }

    /// `ouverture` : centre et rayon en pixels du cercle par lequel la dernière scène apparaît.
    pub fn dessine(&self, vue: &TextureView, (w, h): (u32, u32), scenes: &mut [Active], t: f64, souris: (f64, f64), ouverture: Option<[f32; 3]>) {
        let mut enc = self.device.create_command_encoder(&Default::default());
        let dernier = scenes.len().saturating_sub(1);
        for (i, a) in scenes.iter_mut().enumerate() {
            let rv = match ouverture { Some([x, y, r]) if i == dernier => [x, y, r, 0.], _ => [0., 0., 1e9, 0.] };
            a.scene.anime(t, souris.0, souris.1, rv);
            for (d, (u, ..)) in a.scene.dessins.iter().zip(&a.blocs) { self.queue.write_buffer(u, 0, bytemuck::cast_slice(&d.u)); }
        }
        {
            let mut p = enc.begin_render_pass(&RenderPassDescriptor {
                color_attachments: &[Some(RenderPassColorAttachment { view: vue, depth_slice: None, resolve_target: None, ops: Operations { load: LoadOp::Clear(Color::BLACK), store: StoreOp::Store } })],
                ..Default::default()
            });
            // image 16:9 recadrée pour couvrir l'écran, quelle que soit sa forme
            let k = (w as f32 / 16.).max(h as f32 / 9.);
            let (vw, vh) = (k * 16., k * 9.);
            p.set_viewport((w as f32 - vw) / 2., (h as f32 - vh) / 2., vw, vh, 0., 1.);
            for a in scenes.iter() {
                for (d, (_, g, plan)) in a.scene.dessins.iter().zip(&a.blocs) {
                    p.set_pipeline(plan.as_ref().unwrap_or(&self.pipes[(d.genre == Genre::Nappe) as usize]));
                    p.set_bind_group(0, g, &[]);
                    p.draw(0..if d.genre == Genre::Image { 50 } else { 4 }, 0..d.instances);
                }
            }
        }
        self.queue.submit([enc.finish()]);
    }
}

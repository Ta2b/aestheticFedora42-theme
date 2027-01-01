//! Raw Vulkan 1.1+ wallpaper renderer (`ash` 0.38, zero `wgpu`, zero `naga`, zero runtime GLSL).
//! - Precompiled SPIR-V shaders optimized with `spirv-opt -O`
//! - Vulkan specialization constants per layer (`layer.frag.spv`)
//! - Persistent `VkPipelineCache` stored in `$XDG_RUNTIME_DIR` (RAM tmpfs, never NFS)
//! - Double-buffered uniform buffers & frame sync (`FRAMES_IN_FLIGHT = 2`)
//! - Thread-safe background scene upload with reusable staging buffer
use super::scene::{Kind, Scene};
use ash::{khr, vk};
use std::{
    collections::HashMap,
    ffi::c_void,
    fs,
    path::PathBuf,
    ptr,
    sync::Mutex,
};

pub const FRAMES_IN_FLIGHT: usize = 2;

const LAYER_VERT_SPV: &[u8] = include_bytes!("../../shaders/layer.vert.spv");
const LAYER_FRAG_SPV: &[u8] = include_bytes!("../../shaders/layer.frag.spv");
const MIST_VERT_SPV: &[u8] = include_bytes!("../../shaders/mist.vert.spv");
const MIST_FRAG_SPV: &[u8] = include_bytes!("../../shaders/mist.frag.spv");
const PARTICLES_VERT_SPV: &[u8] = include_bytes!("../../shaders/particles.vert.spv");
const PARTICLES_FRAG_SPV: &[u8] = include_bytes!("../../shaders/particles.frag.spv");

struct VkBuffer {
    handle: vk::Buffer,
    mem: vk::DeviceMemory,
    size: vk::DeviceSize,
    mapped: *mut u8,
}

// SAFETY: VkBuffer handle/memory are only mutated under external synchronization (Mutex or frame fence).
unsafe impl Send for VkBuffer {}
unsafe impl Sync for VkBuffer {}

struct VkImage {
    handle: vk::Image,
    mem: vk::DeviceMemory,
    view: vk::ImageView,
}

unsafe impl Send for VkImage {}
unsafe impl Sync for VkImage {}

struct FrameSync {
    cmd_pool: vk::CommandPool,
    cmd: vk::CommandBuffer,
    img_avail: vk::Semaphore,
    fence: vk::Fence,
}

pub struct ScreenSurface {
    pub surface: vk::SurfaceKHR,
    pub swapchain: vk::SwapchainKHR,
    pub views: Vec<vk::ImageView>,
    pub framebuffers: Vec<vk::Framebuffer>,
    /// Indexed by swapchain image index (not frame-in-flight) per Vulkan sync rules.
    pub render_done: Vec<vk::Semaphore>,
    pub extent: vk::Extent2D,
    frames: [FrameSync; FRAMES_IN_FLIGHT],
    frame_idx: usize,
}

struct DrawBlock {
    ubos: [VkBuffer; FRAMES_IN_FLIGHT],
    desc_sets: [vk::DescriptorSet; FRAMES_IN_FLIGHT],
    pipe: vk::Pipeline,
}

unsafe impl Send for DrawBlock {}
unsafe impl Sync for DrawBlock {}

/// A scene whose images, uniform buffers, descriptor sets and pipelines live on the GPU.
pub struct Loaded {
    scene: Scene,
    images: Vec<VkImage>,
    blocks: Vec<DrawBlock>,
    is_layer: Vec<bool>,
}

struct TransferState {
    #[allow(dead_code)]
    cmd_pool: vk::CommandPool,
    cmd: vk::CommandBuffer,
    fence: vk::Fence,
    staging: Option<VkBuffer>,
}

pub struct Renderer {
    #[allow(dead_code)]
    entry: ash::Entry,
    #[allow(dead_code)]
    instance: ash::Instance,
    surface_ext: khr::surface::Instance,
    wayland_ext: khr::wayland_surface::Instance,
    swapchain_ext: khr::swapchain::Device,
    phys: vk::PhysicalDevice,
    mem_props: vk::PhysicalDeviceMemoryProperties,
    queue_family: u32,
    device: ash::Device,
    queue: Mutex<vk::Queue>,
    transfer: Mutex<TransferState>,
    desc_pool: Mutex<vk::DescriptorPool>,
    pipeline_cache: vk::PipelineCache,
    render_pass: vk::RenderPass,
    pub format: vk::Format,
    layouts: [vk::DescriptorSetLayout; 2], // 0: layer (ubo + sampler), 1: particles/mist (ubo)
    pipe_layouts: [vk::PipelineLayout; 2],
    sampler: vk::Sampler,
    layer_vs: vk::ShaderModule,
    layer_fs: vk::ShaderModule,
    layer_pipes: Mutex<HashMap<u8, vk::Pipeline>>,
    particles_pipe: vk::Pipeline,
    mist_pipe: vk::Pipeline,
}

// SAFETY: Every mutable Vulkan object accessed across threads (queue, transfer pool, desc_pool, layer_pipes) is guarded by a Mutex.
unsafe impl Send for Renderer {}
unsafe impl Sync for Renderer {}

#[repr(C)]
struct LayerSpecData {
    clipped: u32,
    has_motion: u32,
    has_flow: u32,
    sampling: i32,
    has_light: u32,
    has_around: u32,
}

fn cache_path() -> PathBuf {
    // Store in tmpfs ($XDG_RUNTIME_DIR) so 42 NFS home directories never bottleneck startup
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("aesthetic-vk-cache.bin")
}

fn spv_words(bytes: &[u8]) -> Vec<u32> {
    bytes
        .chunks_exact(4)
        .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

fn create_shader(device: &ash::Device, bytes: &[u8]) -> Result<vk::ShaderModule, String> {
    let words = spv_words(bytes);
    let info = vk::ShaderModuleCreateInfo::default().code(&words);
    unsafe { device.create_shader_module(&info, None) }.map_err(|e| format!("shader module: {e}"))
}

fn find_mem_type(
    props: &vk::PhysicalDeviceMemoryProperties,
    type_bits: u32,
    flags: vk::MemoryPropertyFlags,
) -> Option<u32> {
    (0..props.memory_type_count).find(|&i| {
        (type_bits & (1 << i)) != 0
            && props.memory_types[i as usize]
                .property_flags
                .contains(flags)
    })
}

impl Renderer {
    pub fn new(wl_display: *mut c_void, wl_surface: *mut c_void) -> Result<(Self, vk::SurfaceKHR), String> {
        let entry = unsafe { ash::Entry::load() }.map_err(|e| format!("libvulkan load: {e}"))?;
        let app_info = vk::ApplicationInfo::default()
            .application_name(c"aesthetic-engine")
            .application_version(vk::make_api_version(0, 0, 2, 0))
            .engine_name(c"aesthetic-vk")
            .engine_version(vk::make_api_version(0, 0, 2, 0))
            .api_version(vk::API_VERSION_1_1);

        let exts = [
            khr::surface::NAME.as_ptr(),
            khr::wayland_surface::NAME.as_ptr(),
        ];
        let inst_info = vk::InstanceCreateInfo::default()
            .application_info(&app_info)
            .enabled_extension_names(&exts);
        let instance = unsafe { entry.create_instance(&inst_info, None) }
            .map_err(|e| format!("vkCreateInstance: {e}"))?;
        let surface_ext = khr::surface::Instance::new(&entry, &instance);
        let wayland_ext = khr::wayland_surface::Instance::new(&entry, &instance);

        let surf_info = vk::WaylandSurfaceCreateInfoKHR::default()
            .display(wl_display)
            .surface(wl_surface);
        let first_surface = unsafe { wayland_ext.create_wayland_surface(&surf_info, None) }
            .map_err(|e| format!("wayland surface: {e}"))?;

        let phys_list = unsafe { instance.enumerate_physical_devices() }
            .map_err(|e| format!("enumerate_physical_devices: {e}"))?;
        let mut chosen: Option<(vk::PhysicalDevice, u32, u8)> = None;
        for &p in &phys_list {
            let props = unsafe { instance.get_physical_device_properties(p) };
            let qfs = unsafe { instance.get_physical_device_queue_family_properties(p) };
            let qf = qfs.iter().enumerate().position(|(i, q)| {
                q.queue_flags.contains(vk::QueueFlags::GRAPHICS)
                    && unsafe {
                        surface_ext
                            .get_physical_device_surface_support(p, i as u32, first_surface)
                            .unwrap_or(false)
                    }
            });
            let Some(qf) = qf else { continue };
            let rank = match props.device_type {
                vk::PhysicalDeviceType::DISCRETE_GPU => 3,
                vk::PhysicalDeviceType::INTEGRATED_GPU => 2,
                vk::PhysicalDeviceType::VIRTUAL_GPU => 1,
                _ => 0,
            };
            if chosen.is_none_or(|c| rank > c.2) {
                chosen = Some((p, qf as u32, rank));
            }
        }
        let Some((phys, queue_family, _)) = chosen else {
            unsafe { surface_ext.destroy_surface(first_surface, None) };
            return Err("no Vulkan GPU supporting Wayland graphics".into());
        };

        let fmts = unsafe { surface_ext.get_physical_device_surface_formats(phys, first_surface) }
            .map_err(|e| e.to_string())?;
        // Non-sRGB format preserves exact original colors and premultiplied blending
        let format = fmts
            .iter()
            .map(|f| f.format)
            .find(|&f| matches!(f, vk::Format::B8G8R8A8_UNORM | vk::Format::R8G8B8A8_UNORM))
            .or_else(|| fmts.first().map(|f| f.format))
            .ok_or("no surface format")?;

        let mem_props = unsafe { instance.get_physical_device_memory_properties(phys) };
        let q_prio = [1.0f32];
        let q_info = vk::DeviceQueueCreateInfo::default()
            .queue_family_index(queue_family)
            .queue_priorities(&q_prio);
        let dev_exts = [khr::swapchain::NAME.as_ptr()];
        let dev_info = vk::DeviceCreateInfo::default()
            .queue_create_infos(std::slice::from_ref(&q_info))
            .enabled_extension_names(&dev_exts);
        let device = unsafe { instance.create_device(phys, &dev_info, None) }
            .map_err(|e| format!("vkCreateDevice: {e}"))?;
        let queue = unsafe { device.get_device_queue(queue_family, 0) };
        let swapchain_ext = khr::swapchain::Device::new(&instance, &device);

        // Load persistent pipeline cache from tmpfs
        let initial_cache = fs::read(cache_path()).unwrap_or_default();
        let cache_info = vk::PipelineCacheCreateInfo::default().initial_data(&initial_cache);
        let pipeline_cache = unsafe { device.create_pipeline_cache(&cache_info, None) }
            .map_err(|e| format!("pipeline cache: {e}"))?;

        // Classic Vulkan 1.1 render pass (clear black -> present)
        let attach = vk::AttachmentDescription::default()
            .format(format)
            .samples(vk::SampleCountFlags::TYPE_1)
            .load_op(vk::AttachmentLoadOp::CLEAR)
            .store_op(vk::AttachmentStoreOp::STORE)
            .stencil_load_op(vk::AttachmentLoadOp::DONT_CARE)
            .stencil_store_op(vk::AttachmentStoreOp::DONT_CARE)
            .initial_layout(vk::ImageLayout::UNDEFINED)
            .final_layout(vk::ImageLayout::PRESENT_SRC_KHR);
        let color_ref = vk::AttachmentReference::default()
            .attachment(0)
            .layout(vk::ImageLayout::COLOR_ATTACHMENT_OPTIMAL);
        let subpass = vk::SubpassDescription::default()
            .pipeline_bind_point(vk::PipelineBindPoint::GRAPHICS)
            .color_attachments(std::slice::from_ref(&color_ref));
        let dep = vk::SubpassDependency::default()
            .src_subpass(vk::SUBPASS_EXTERNAL)
            .dst_subpass(0)
            .src_stage_mask(vk::PipelineStageFlags::COLOR_ATTACHMENT_OUTPUT)
            .dst_stage_mask(vk::PipelineStageFlags::COLOR_ATTACHMENT_OUTPUT)
            .dst_access_mask(vk::AccessFlags::COLOR_ATTACHMENT_WRITE);
        let rp_info = vk::RenderPassCreateInfo::default()
            .attachments(std::slice::from_ref(&attach))
            .subpasses(std::slice::from_ref(&subpass))
            .dependencies(std::slice::from_ref(&dep));
        let render_pass = unsafe { device.create_render_pass(&rp_info, None) }
            .map_err(|e| format!("render pass: {e}"))?;

        // Descriptor set layouts: [0] = layer (UBO + combined sampler), [1] = particles/mist (UBO)
        let ubo_bind = vk::DescriptorSetLayoutBinding::default()
            .binding(0)
            .descriptor_type(vk::DescriptorType::UNIFORM_BUFFER)
            .descriptor_count(1)
            .stage_flags(vk::ShaderStageFlags::VERTEX | vk::ShaderStageFlags::FRAGMENT);
        let tex_bind = vk::DescriptorSetLayoutBinding::default()
            .binding(1)
            .descriptor_type(vk::DescriptorType::COMBINED_IMAGE_SAMPLER)
            .descriptor_count(1)
            .stage_flags(vk::ShaderStageFlags::FRAGMENT);
        let l0_binds = [ubo_bind, tex_bind];
        let l0 = unsafe {
            device.create_descriptor_set_layout(
                &vk::DescriptorSetLayoutCreateInfo::default().bindings(&l0_binds),
                None,
            )
        }
        .map_err(|e| e.to_string())?;
        let l1 = unsafe {
            device.create_descriptor_set_layout(
                &vk::DescriptorSetLayoutCreateInfo::default()
                    .bindings(std::slice::from_ref(&ubo_bind)),
                None,
            )
        }
        .map_err(|e| e.to_string())?;

        let pl0 = unsafe {
            device.create_pipeline_layout(
                &vk::PipelineLayoutCreateInfo::default().set_layouts(std::slice::from_ref(&l0)),
                None,
            )
        }
        .map_err(|e| e.to_string())?;
        let pl1 = unsafe {
            device.create_pipeline_layout(
                &vk::PipelineLayoutCreateInfo::default().set_layouts(std::slice::from_ref(&l1)),
                None,
            )
        }
        .map_err(|e| e.to_string())?;

        // Descriptor pool sized generously for simultaneous scenes during reveal transitions
        let pool_sizes = [
            vk::DescriptorPoolSize::default()
                .ty(vk::DescriptorType::UNIFORM_BUFFER)
                .descriptor_count(512),
            vk::DescriptorPoolSize::default()
                .ty(vk::DescriptorType::COMBINED_IMAGE_SAMPLER)
                .descriptor_count(256),
        ];
        let desc_pool = unsafe {
            device.create_descriptor_pool(
                &vk::DescriptorPoolCreateInfo::default()
                    .flags(vk::DescriptorPoolCreateFlags::FREE_DESCRIPTOR_SET)
                    .max_sets(512)
                    .pool_sizes(&pool_sizes),
                None,
            )
        }
        .map_err(|e| e.to_string())?;

        let sampler = unsafe {
            device.create_sampler(
                &vk::SamplerCreateInfo::default()
                    .mag_filter(vk::Filter::LINEAR)
                    .min_filter(vk::Filter::LINEAR)
                    .mipmap_mode(vk::SamplerMipmapMode::LINEAR)
                    .address_mode_u(vk::SamplerAddressMode::CLAMP_TO_EDGE)
                    .address_mode_v(vk::SamplerAddressMode::CLAMP_TO_EDGE)
                    .address_mode_w(vk::SamplerAddressMode::CLAMP_TO_EDGE)
                    .max_lod(vk::LOD_CLAMP_NONE),
                None,
            )
        }
        .map_err(|e| e.to_string())?;

        let layer_vs = create_shader(&device, LAYER_VERT_SPV)?;
        let layer_fs = create_shader(&device, LAYER_FRAG_SPV)?;
        let p_vs = create_shader(&device, PARTICLES_VERT_SPV)?;
        let p_fs = create_shader(&device, PARTICLES_FRAG_SPV)?;
        let m_vs = create_shader(&device, MIST_VERT_SPV)?;
        let m_fs = create_shader(&device, MIST_FRAG_SPV)?;

        let particles_pipe = build_pipeline(&device, pipeline_cache, render_pass, pl1, p_vs, p_fs, None)?;
        let mist_pipe = build_pipeline(&device, pipeline_cache, render_pass, pl1, m_vs, m_fs, None)?;
        unsafe {
            device.destroy_shader_module(p_vs, None);
            device.destroy_shader_module(p_fs, None);
            device.destroy_shader_module(m_vs, None);
            device.destroy_shader_module(m_fs, None);
        }

        let tr_pool = unsafe {
            device.create_command_pool(
                &vk::CommandPoolCreateInfo::default()
                    .queue_family_index(queue_family)
                    .flags(vk::CommandPoolCreateFlags::RESET_COMMAND_BUFFER),
                None,
            )
        }
        .map_err(|e| e.to_string())?;
        let tr_cmd = unsafe {
            device.allocate_command_buffers(
                &vk::CommandBufferAllocateInfo::default()
                    .command_pool(tr_pool)
                    .level(vk::CommandBufferLevel::PRIMARY)
                    .command_buffer_count(1),
            )
        }
        .map_err(|e| e.to_string())?[0];
        let tr_fence = unsafe { device.create_fence(&vk::FenceCreateInfo::default(), None) }
            .map_err(|e| e.to_string())?;

        Ok((
            Renderer {
                entry,
                instance,
                surface_ext,
                wayland_ext,
                swapchain_ext,
                phys,
                mem_props,
                queue_family,
                device,
                queue: Mutex::new(queue),
                transfer: Mutex::new(TransferState {
                    cmd_pool: tr_pool,
                    cmd: tr_cmd,
                    fence: tr_fence,
                    staging: None,
                }),
                desc_pool: Mutex::new(desc_pool),
                pipeline_cache,
                render_pass,
                format,
                layouts: [l0, l1],
                pipe_layouts: [pl0, pl1],
                sampler,
                layer_vs,
                layer_fs,
                layer_pipes: Mutex::new(HashMap::new()),
                particles_pipe,
                mist_pipe,
            },
            first_surface,
        ))
    }

    pub fn create_surface(
        &self,
        wl_display: *mut c_void,
        wl_surface: *mut c_void,
    ) -> Result<vk::SurfaceKHR, String> {
        let info = vk::WaylandSurfaceCreateInfoKHR::default()
            .display(wl_display)
            .surface(wl_surface);
        unsafe { self.wayland_ext.create_wayland_surface(&info, None) }
            .map_err(|e| format!("wayland surface: {e}"))
    }

    pub fn create_screen_surface(&self, surface: vk::SurfaceKHR) -> Result<ScreenSurface, String> {
        let mut frames = Vec::with_capacity(FRAMES_IN_FLIGHT);
        for _ in 0..FRAMES_IN_FLIGHT {
            let cmd_pool = unsafe {
                self.device.create_command_pool(
                    &vk::CommandPoolCreateInfo::default()
                        .queue_family_index(self.queue_family)
                        .flags(vk::CommandPoolCreateFlags::RESET_COMMAND_BUFFER),
                    None,
                )
            }
            .map_err(|e| e.to_string())?;
            let cmd = unsafe {
                self.device.allocate_command_buffers(
                    &vk::CommandBufferAllocateInfo::default()
                        .command_pool(cmd_pool)
                        .level(vk::CommandBufferLevel::PRIMARY)
                        .command_buffer_count(1),
                )
            }
            .map_err(|e| e.to_string())?[0];
            let img_avail =
                unsafe { self.device.create_semaphore(&vk::SemaphoreCreateInfo::default(), None) }
                    .map_err(|e| e.to_string())?;
            let fence = unsafe {
                self.device.create_fence(
                    &vk::FenceCreateInfo::default().flags(vk::FenceCreateFlags::SIGNALED),
                    None,
                )
            }
            .map_err(|e| e.to_string())?;
            frames.push(FrameSync {
                cmd_pool,
                cmd,
                img_avail,
                fence,
            });
        }
        Ok(ScreenSurface {
            surface,
            swapchain: vk::SwapchainKHR::null(),
            views: Vec::new(),
            framebuffers: Vec::new(),
            render_done: Vec::new(),
            extent: vk::Extent2D { width: 0, height: 0 },
            frames: frames.try_into().ok().expect("2 frames"),
            frame_idx: 0,
        })
    }

    pub fn configure_surface(&self, s: &mut ScreenSurface, width: u32, height: u32) -> Result<(), String> {
        let caps = unsafe {
            self.surface_ext
                .get_physical_device_surface_capabilities(self.phys, s.surface)
        }
        .map_err(|e| e.to_string())?;
        let modes = unsafe {
            self.surface_ext
                .get_physical_device_surface_present_modes(self.phys, s.surface)
        }
        .map_err(|e| e.to_string())?;

        let extent = if caps.current_extent.width != u32::MAX {
            caps.current_extent
        } else {
            vk::Extent2D {
                width: width.clamp(caps.min_image_extent.width, caps.max_image_extent.width),
                height: height.clamp(caps.min_image_extent.height, caps.max_image_extent.height),
            }
        };
        if extent.width == 0 || extent.height == 0 {
            return Ok(());
        }

        let _q = self.queue.lock().unwrap();
        let _ = unsafe { self.device.device_wait_idle() };

        let mut img_count = caps.min_image_count.max(3);
        if caps.max_image_count > 0 {
            img_count = img_count.min(caps.max_image_count);
        }
        let present_mode = if modes.contains(&vk::PresentModeKHR::MAILBOX) {
            vk::PresentModeKHR::MAILBOX
        } else {
            vk::PresentModeKHR::FIFO
        };
        let composite_alpha = if caps
            .supported_composite_alpha
            .contains(vk::CompositeAlphaFlagsKHR::OPAQUE)
        {
            vk::CompositeAlphaFlagsKHR::OPAQUE
        } else {
            vk::CompositeAlphaFlagsKHR::PRE_MULTIPLIED
        };

        let old_sc = s.swapchain;
        let sc_info = vk::SwapchainCreateInfoKHR::default()
            .surface(s.surface)
            .min_image_count(img_count)
            .image_format(self.format)
            .image_color_space(vk::ColorSpaceKHR::SRGB_NONLINEAR)
            .image_extent(extent)
            .image_array_layers(1)
            .image_usage(vk::ImageUsageFlags::COLOR_ATTACHMENT)
            .image_sharing_mode(vk::SharingMode::EXCLUSIVE)
            .pre_transform(caps.current_transform)
            .composite_alpha(composite_alpha)
            .present_mode(present_mode)
            .clipped(true)
            .old_swapchain(old_sc);
        let new_sc = unsafe { self.swapchain_ext.create_swapchain(&sc_info, None) }
            .map_err(|e| format!("create_swapchain: {e}"))?;

        for fb in s.framebuffers.drain(..) {
            unsafe { self.device.destroy_framebuffer(fb, None) };
        }
        for v in s.views.drain(..) {
            unsafe { self.device.destroy_image_view(v, None) };
        }
        for sem in s.render_done.drain(..) {
            unsafe { self.device.destroy_semaphore(sem, None) };
        }
        if old_sc != vk::SwapchainKHR::null() {
            unsafe { self.swapchain_ext.destroy_swapchain(old_sc, None) };
        }

        let images = unsafe { self.swapchain_ext.get_swapchain_images(new_sc) }
            .map_err(|e| e.to_string())?;
        let mut views = Vec::with_capacity(images.len());
        let mut framebuffers = Vec::with_capacity(images.len());
        let mut render_done = Vec::with_capacity(images.len());
        for img in images {
            let v_info = vk::ImageViewCreateInfo::default()
                .image(img)
                .view_type(vk::ImageViewType::TYPE_2D)
                .format(self.format)
                .subresource_range(vk::ImageSubresourceRange {
                    aspect_mask: vk::ImageAspectFlags::COLOR,
                    base_mip_level: 0,
                    level_count: 1,
                    base_array_layer: 0,
                    layer_count: 1,
                });
            let view = unsafe { self.device.create_image_view(&v_info, None) }
                .map_err(|e| e.to_string())?;
            let fb_info = vk::FramebufferCreateInfo::default()
                .render_pass(self.render_pass)
                .attachments(std::slice::from_ref(&view))
                .width(extent.width)
                .height(extent.height)
                .layers(1);
            let fb = unsafe { self.device.create_framebuffer(&fb_info, None) }
                .map_err(|e| e.to_string())?;
            let sem =
                unsafe { self.device.create_semaphore(&vk::SemaphoreCreateInfo::default(), None) }
                    .map_err(|e| e.to_string())?;
            views.push(view);
            framebuffers.push(fb);
            render_done.push(sem);
        }

        s.swapchain = new_sc;
        s.views = views;
        s.framebuffers = framebuffers;
        s.render_done = render_done;
        s.extent = extent;
        Ok(())
    }

    pub fn destroy_screen_surface(&self, mut s: ScreenSurface) {
        let _q = self.queue.lock().unwrap();
        let _ = unsafe { self.device.device_wait_idle() };
        for fb in s.framebuffers.drain(..) {
            unsafe { self.device.destroy_framebuffer(fb, None) };
        }
        for v in s.views.drain(..) {
            unsafe { self.device.destroy_image_view(v, None) };
        }
        for sem in s.render_done.drain(..) {
            unsafe { self.device.destroy_semaphore(sem, None) };
        }
        if s.swapchain != vk::SwapchainKHR::null() {
            unsafe { self.swapchain_ext.destroy_swapchain(s.swapchain, None) };
        }
        for f in s.frames {
            unsafe {
                self.device.destroy_fence(f.fence, None);
                self.device.destroy_semaphore(f.img_avail, None);
                self.device.destroy_command_pool(f.cmd_pool, None);
            }
        }
        unsafe { self.surface_ext.destroy_surface(s.surface, None) };
    }

    fn create_buffer(
        &self,
        size: vk::DeviceSize,
        usage: vk::BufferUsageFlags,
        host_visible: bool,
    ) -> Result<VkBuffer, String> {
        let info = vk::BufferCreateInfo::default()
            .size(size)
            .usage(usage)
            .sharing_mode(vk::SharingMode::EXCLUSIVE);
        let handle = unsafe { self.device.create_buffer(&info, None) }.map_err(|e| e.to_string())?;
        let req = unsafe { self.device.get_buffer_memory_requirements(handle) };
        let flags = if host_visible {
            vk::MemoryPropertyFlags::HOST_VISIBLE | vk::MemoryPropertyFlags::HOST_COHERENT
        } else {
            vk::MemoryPropertyFlags::DEVICE_LOCAL
        };
        let mt = find_mem_type(&self.mem_props, req.memory_type_bits, flags)
            .ok_or("no compatible buffer memory type")?;
        let mem = unsafe {
            self.device.allocate_memory(
                &vk::MemoryAllocateInfo::default()
                    .allocation_size(req.size)
                    .memory_type_index(mt),
                None,
            )
        }
        .map_err(|e| e.to_string())?;
        unsafe { self.device.bind_buffer_memory(handle, mem, 0) }.map_err(|e| e.to_string())?;
        let mapped = if host_visible {
            unsafe { self.device.map_memory(mem, 0, size, vk::MemoryMapFlags::empty()) }
                .map_err(|e| e.to_string())? as *mut u8
        } else {
            ptr::null_mut()
        };
        Ok(VkBuffer { handle, mem, size, mapped })
    }

    fn destroy_buffer(&self, b: VkBuffer) {
        unsafe {
            if !b.mapped.is_null() {
                self.device.unmap_memory(b.mem);
            }
            self.device.destroy_buffer(b.handle, None);
            self.device.free_memory(b.mem, None);
        }
    }

    fn destroy_image(&self, im: VkImage) {
        unsafe {
            self.device.destroy_image_view(im.view, None);
            self.device.destroy_image(im.handle, None);
            self.device.free_memory(im.mem, None);
        }
    }

    fn create_image(&self, levels: &[(u32, u32, Vec<u8>)]) -> Result<VkImage, String> {
        let (w0, h0, _) = levels[0];
        let mip_count = levels.len() as u32;
        let img_info = vk::ImageCreateInfo::default()
            .image_type(vk::ImageType::TYPE_2D)
            .format(vk::Format::R8G8B8A8_UNORM)
            .extent(vk::Extent3D { width: w0, height: h0, depth: 1 })
            .mip_levels(mip_count)
            .array_layers(1)
            .samples(vk::SampleCountFlags::TYPE_1)
            .tiling(vk::ImageTiling::OPTIMAL)
            .usage(vk::ImageUsageFlags::SAMPLED | vk::ImageUsageFlags::TRANSFER_DST)
            .sharing_mode(vk::SharingMode::EXCLUSIVE)
            .initial_layout(vk::ImageLayout::UNDEFINED);
        let handle = unsafe { self.device.create_image(&img_info, None) }.map_err(|e| e.to_string())?;
        let req = unsafe { self.device.get_image_memory_requirements(handle) };
        let mt = find_mem_type(
            &self.mem_props,
            req.memory_type_bits,
            vk::MemoryPropertyFlags::DEVICE_LOCAL,
        )
        .ok_or("no device-local image memory")?;
        let mem = unsafe {
            self.device.allocate_memory(
                &vk::MemoryAllocateInfo::default()
                    .allocation_size(req.size)
                    .memory_type_index(mt),
                None,
            )
        }
        .map_err(|e| e.to_string())?;
        unsafe { self.device.bind_image_memory(handle, mem, 0) }.map_err(|e| e.to_string())?;
        let v_info = vk::ImageViewCreateInfo::default()
            .image(handle)
            .view_type(vk::ImageViewType::TYPE_2D)
            .format(vk::Format::R8G8B8A8_UNORM)
            .subresource_range(vk::ImageSubresourceRange {
                aspect_mask: vk::ImageAspectFlags::COLOR,
                base_mip_level: 0,
                level_count: mip_count,
                base_array_layer: 0,
                layer_count: 1,
            });
        let view = unsafe { self.device.create_image_view(&v_info, None) }.map_err(|e| e.to_string())?;
        Ok(VkImage { handle, mem, view })
    }

    fn upload_images(&self, raw_images: &[super::scene::Image]) -> Result<Vec<VkImage>, String> {
        const MAX_BATCH_BYTES: usize = 32 * 1024 * 1024;
        let mut images = Vec::with_capacity(raw_images.len());
        for im in raw_images {
            match self.create_image(&im.levels) {
                Ok(vk_im) => images.push(vk_im),
                Err(e) => {
                    for created in images {
                        self.destroy_image(created);
                    }
                    return Err(e);
                }
            }
        }
        if raw_images.is_empty() {
            return Ok(images);
        }

        let mut tr = self.transfer.lock().unwrap();
        let mut start = 0usize;
        let upload_res: Result<(), String> = (|| {
            while start < raw_images.len() {
                let mut end = start;
                let mut batch_bytes = 0usize;
                while end < raw_images.len() {
                    let img_bytes: usize = raw_images[end]
                        .levels
                        .iter()
                        .map(|l| (l.2.len() + 15) & !15)
                        .sum();
                    if end > start && batch_bytes + img_bytes > MAX_BATCH_BYTES {
                        break;
                    }
                    batch_bytes += img_bytes;
                    end += 1;
                }

                let need = batch_bytes.max(64 * 1024) as vk::DeviceSize;
                if tr.staging.as_ref().is_none_or(|b| b.size < need) {
                    if let Some(old) = tr.staging.take() {
                        self.destroy_buffer(old);
                    }
                    tr.staging = Some(self.create_buffer(
                        need,
                        vk::BufferUsageFlags::TRANSFER_SRC,
                        true,
                    )?);
                }
                let staging = tr.staging.as_ref().unwrap();
                let mut offset = 0usize;
                let mut to_dst_barriers = Vec::with_capacity(end - start);
                let mut to_read_barriers = Vec::with_capacity(end - start);
                let mut copies: Vec<(vk::Image, Vec<vk::BufferImageCopy>)> =
                    Vec::with_capacity(end - start);

                for idx in start..end {
                    let levels = &raw_images[idx].levels;
                    let handle = images[idx].handle;
                    let mip_count = levels.len() as u32;
                    let mut regions = Vec::with_capacity(levels.len());
                    for (mip, &(mw, mh, ref data)) in levels.iter().enumerate() {
                        unsafe {
                            ptr::copy_nonoverlapping(
                                data.as_ptr(),
                                staging.mapped.add(offset),
                                data.len(),
                            );
                        }
                        regions.push(vk::BufferImageCopy {
                            buffer_offset: offset as vk::DeviceSize,
                            buffer_row_length: 0,
                            buffer_image_height: 0,
                            image_subresource: vk::ImageSubresourceLayers {
                                aspect_mask: vk::ImageAspectFlags::COLOR,
                                mip_level: mip as u32,
                                base_array_layer: 0,
                                layer_count: 1,
                            },
                            image_offset: vk::Offset3D { x: 0, y: 0, z: 0 },
                            image_extent: vk::Extent3D { width: mw, height: mh, depth: 1 },
                        });
                        offset = (offset + data.len() + 15) & !15;
                    }
                    let range = vk::ImageSubresourceRange {
                        aspect_mask: vk::ImageAspectFlags::COLOR,
                        base_mip_level: 0,
                        level_count: mip_count,
                        base_array_layer: 0,
                        layer_count: 1,
                    };
                    to_dst_barriers.push(
                        vk::ImageMemoryBarrier::default()
                            .src_access_mask(vk::AccessFlags::empty())
                            .dst_access_mask(vk::AccessFlags::TRANSFER_WRITE)
                            .old_layout(vk::ImageLayout::UNDEFINED)
                            .new_layout(vk::ImageLayout::TRANSFER_DST_OPTIMAL)
                            .image(handle)
                            .subresource_range(range),
                    );
                    to_read_barriers.push(
                        vk::ImageMemoryBarrier::default()
                            .src_access_mask(vk::AccessFlags::TRANSFER_WRITE)
                            .dst_access_mask(vk::AccessFlags::SHADER_READ)
                            .old_layout(vk::ImageLayout::TRANSFER_DST_OPTIMAL)
                            .new_layout(vk::ImageLayout::SHADER_READ_ONLY_OPTIMAL)
                            .image(handle)
                            .subresource_range(range),
                    );
                    copies.push((handle, regions));
                }

                let cmd = tr.cmd;
                unsafe {
                    self.device
                        .reset_command_buffer(cmd, vk::CommandBufferResetFlags::empty())
                        .map_err(|e| e.to_string())?;
                    self.device
                        .begin_command_buffer(
                            cmd,
                            &vk::CommandBufferBeginInfo::default()
                                .flags(vk::CommandBufferUsageFlags::ONE_TIME_SUBMIT),
                        )
                        .map_err(|e| e.to_string())?;
                    self.device.cmd_pipeline_barrier(
                        cmd,
                        vk::PipelineStageFlags::TOP_OF_PIPE,
                        vk::PipelineStageFlags::TRANSFER,
                        vk::DependencyFlags::empty(),
                        &[],
                        &[],
                        &to_dst_barriers,
                    );
                    for (handle, regions) in &copies {
                        self.device.cmd_copy_buffer_to_image(
                            cmd,
                            staging.handle,
                            *handle,
                            vk::ImageLayout::TRANSFER_DST_OPTIMAL,
                            regions,
                        );
                    }
                    self.device.cmd_pipeline_barrier(
                        cmd,
                        vk::PipelineStageFlags::TRANSFER,
                        vk::PipelineStageFlags::FRAGMENT_SHADER,
                        vk::DependencyFlags::empty(),
                        &[],
                        &[],
                        &to_read_barriers,
                    );
                    self.device
                        .end_command_buffer(cmd)
                        .map_err(|e| e.to_string())?;
                    self.device
                        .reset_fences(std::slice::from_ref(&tr.fence))
                        .map_err(|e| e.to_string())?;
                    {
                        let q = self.queue.lock().unwrap();
                        let sub =
                            vk::SubmitInfo::default().command_buffers(std::slice::from_ref(&cmd));
                        self.device
                            .queue_submit(*q, std::slice::from_ref(&sub), tr.fence)
                            .map_err(|e| e.to_string())?;
                    }
                    self.device
                        .wait_for_fences(std::slice::from_ref(&tr.fence), true, u64::MAX)
                        .map_err(|e| e.to_string())?;
                }
                start = end;
            }
            Ok(())
        })();

        // Release staging buffer after scene load so idle RSS/VRAM stays low
        if let Some(old) = tr.staging.take() {
            self.destroy_buffer(old);
        }
        if let Err(e) = upload_res {
            for created in images {
                self.destroy_image(created);
            }
            return Err(e);
        }
        Ok(images)
    }

    fn get_layer_pipeline(&self, spec_key: u8) -> Result<vk::Pipeline, String> {
        let mut map = self.layer_pipes.lock().unwrap();
        if let Some(&p) = map.get(&spec_key) {
            return Ok(p);
        }
        let spec = LayerSpecData {
            clipped: (spec_key & 1) as u32,
            has_motion: ((spec_key >> 1) & 1) as u32,
            has_flow: ((spec_key >> 2) & 1) as u32,
            sampling: ((spec_key >> 3) & 3) as i32,
            has_light: ((spec_key >> 5) & 1) as u32,
            has_around: ((spec_key >> 6) & 1) as u32,
        };
        let p = build_pipeline(
            &self.device,
            self.pipeline_cache,
            self.render_pass,
            self.pipe_layouts[0],
            self.layer_vs,
            self.layer_fs,
            Some(&spec),
        )?;
        map.insert(spec_key, p);
        drop(map);
        self.save_pipeline_cache();
        Ok(p)
    }

    fn save_pipeline_cache(&self) {
        if let Ok(data) = unsafe { self.device.get_pipeline_cache_data(self.pipeline_cache) } {
            let path = cache_path();
            let tmp = path.with_extension("tmp");
            if fs::write(&tmp, &data).is_ok() {
                let _ = fs::rename(&tmp, &path);
            }
        }
    }

    pub fn load(&self, mut scene: Scene) -> Result<Loaded, String> {
        let raw_images = std::mem::take(&mut scene.images);
        let images = self.upload_images(&raw_images)?;

        let mut blocks = Vec::with_capacity(scene.draws.len());
        let mut is_layer = Vec::with_capacity(scene.draws.len());
        for d in &scene.draws {
            let u_size = (d.u.len() * 4) as vk::DeviceSize;
            let u0 = self.create_buffer(u_size, vk::BufferUsageFlags::UNIFORM_BUFFER, true)?;
            let u1 = self.create_buffer(u_size, vk::BufferUsageFlags::UNIFORM_BUFFER, true)?;
            let layer = d.kind == Kind::Image;
            let layout = self.layouts[(!layer) as usize];
            let sets = {
                let pool = self.desc_pool.lock().unwrap();
                let set_layouts = [layout, layout];
                let alloc = vk::DescriptorSetAllocateInfo::default()
                    .descriptor_pool(*pool)
                    .set_layouts(&set_layouts);
                unsafe { self.device.allocate_descriptor_sets(&alloc) }
                    .map_err(|e| format!("allocate_descriptor_sets: {e}"))?
            };
            for (i, ubuf) in [&u0, &u1].iter().enumerate() {
                let buf_info = vk::DescriptorBufferInfo::default()
                    .buffer(ubuf.handle)
                    .offset(0)
                    .range(u_size);
                let w_ubo = vk::WriteDescriptorSet::default()
                    .dst_set(sets[i])
                    .dst_binding(0)
                    .descriptor_type(vk::DescriptorType::UNIFORM_BUFFER)
                    .buffer_info(std::slice::from_ref(&buf_info));
                if layer {
                    let img_info = vk::DescriptorImageInfo::default()
                        .sampler(self.sampler)
                        .image_view(images[d.image].view)
                        .image_layout(vk::ImageLayout::SHADER_READ_ONLY_OPTIMAL);
                    let w_img = vk::WriteDescriptorSet::default()
                        .dst_set(sets[i])
                        .dst_binding(1)
                        .descriptor_type(vk::DescriptorType::COMBINED_IMAGE_SAMPLER)
                        .image_info(std::slice::from_ref(&img_info));
                    unsafe { self.device.update_descriptor_sets(&[w_ubo, w_img], &[]) };
                } else {
                    unsafe { self.device.update_descriptor_sets(&[w_ubo], &[]) };
                }
            }
            let pipe = match d.kind {
                Kind::Image => self.get_layer_pipeline(d.spec_key)?,
                Kind::Particles => self.particles_pipe,
                Kind::Mist => self.mist_pipe,
            };
            blocks.push(DrawBlock {
                ubos: [u0, u1],
                desc_sets: [sets[0], sets[1]],
                pipe,
            });
            is_layer.push(layer);
        }

        Ok(Loaded { scene, images, blocks, is_layer })
    }

    pub fn destroy_scene(&self, loaded: Loaded) {
        {
            let _q = self.queue.lock().unwrap();
            let _ = unsafe { self.device.device_wait_idle() };
        }
        let mut sets = Vec::with_capacity(loaded.blocks.len() * FRAMES_IN_FLIGHT);
        for b in loaded.blocks {
            for u in b.ubos {
                self.destroy_buffer(u);
            }
            sets.extend_from_slice(&b.desc_sets);
        }
        if !sets.is_empty() {
            let pool = self.desc_pool.lock().unwrap();
            let _ = unsafe { self.device.free_descriptor_sets(*pool, &sets) };
        }
        for im in loaded.images {
            self.destroy_image(im);
        }
    }

    /// Draws `scenes` into `screen`, running `before_present()` right before `vkQueuePresentKHR`
    /// so Wayland `wl_surface.frame` / presentation feedback / flush are committed atomically.
    pub fn draw_and_present<F: FnOnce()>(
        &self,
        screen: &mut ScreenSurface,
        scenes: &mut [Loaded],
        t: f64,
        mouse: (f64, f64),
        reveal: Option<[f32; 3]>,
        before_present: F,
    ) -> Result<(), vk::Result> {
        if screen.swapchain == vk::SwapchainKHR::null() || screen.extent.width == 0 {
            return Ok(());
        }
        let fi = screen.frame_idx;
        let frame = &screen.frames[fi];
        let fence = frame.fence;
        unsafe { self.device.wait_for_fences(std::slice::from_ref(&fence), true, u64::MAX)? };

        let (img_idx, suboptimal) = unsafe {
            self.swapchain_ext
                .acquire_next_image(screen.swapchain, u64::MAX, frame.img_avail, vk::Fence::null())
        }?;
        unsafe { self.device.reset_fences(std::slice::from_ref(&fence))? };

        // Update this frame slot's double-buffered uniform buffers
        let last = scenes.len().saturating_sub(1);
        for (i, a) in scenes.iter_mut().enumerate() {
            let rv = match reveal {
                Some([x, y, r]) if i == last => [x, y, r, 0.],
                _ => [0., 0., 1e9, 0.],
            };
            a.scene.animate(t, mouse.0, mouse.1, rv);
            for (d, b) in a.scene.draws.iter().zip(&a.blocks) {
                let bytes: &[u8] = bytemuck::cast_slice(&d.u);
                unsafe {
                    ptr::copy_nonoverlapping(bytes.as_ptr(), b.ubos[fi].mapped, bytes.len());
                }
            }
        }

        let cmd = frame.cmd;
        let (w, h) = (screen.extent.width, screen.extent.height);
        let clear = vk::ClearValue {
            color: vk::ClearColorValue { float32: [0.0, 0.0, 0.0, 1.0] },
        };
        let rp_begin = vk::RenderPassBeginInfo::default()
            .render_pass(self.render_pass)
            .framebuffer(screen.framebuffers[img_idx as usize])
            .render_area(vk::Rect2D {
                offset: vk::Offset2D { x: 0, y: 0 },
                extent: screen.extent,
            })
            .clear_values(std::slice::from_ref(&clear));

        // Cover 16:9 viewport cropped to screen aspect ratio.
        // Negative viewport height (Vulkan 1.1 core / VK_KHR_maintenance1) flips clip-space +Y up
        // to screen top, matching the WebGPU/OpenGL convention used by the shaders.
        let k = (w as f32 / 16.).max(h as f32 / 9.);
        let (vw, vh) = (k * 16., k * 9.);
        let viewport = vk::Viewport {
            x: (w as f32 - vw) * 0.5,
            y: (h as f32 + vh) * 0.5,
            width: vw,
            height: -vh,
            min_depth: 0.0,
            max_depth: 1.0,
        };
        let scissor = vk::Rect2D {
            offset: vk::Offset2D { x: 0, y: 0 },
            extent: screen.extent,
        };

        unsafe {
            self.device.reset_command_buffer(cmd, vk::CommandBufferResetFlags::empty())?;
            self.device.begin_command_buffer(
                cmd,
                &vk::CommandBufferBeginInfo::default()
                    .flags(vk::CommandBufferUsageFlags::ONE_TIME_SUBMIT),
            )?;
            self.device
                .cmd_begin_render_pass(cmd, &rp_begin, vk::SubpassContents::INLINE);
            self.device.cmd_set_viewport(cmd, 0, std::slice::from_ref(&viewport));
            self.device.cmd_set_scissor(cmd, 0, std::slice::from_ref(&scissor));

            let mut cur_pipe = vk::Pipeline::null();
            for a in scenes.iter() {
                for ((d, b), &is_layer) in a.scene.draws.iter().zip(&a.blocks).zip(&a.is_layer) {
                    if b.pipe != cur_pipe {
                        self.device
                            .cmd_bind_pipeline(cmd, vk::PipelineBindPoint::GRAPHICS, b.pipe);
                        cur_pipe = b.pipe;
                    }
                    let pl = self.pipe_layouts[(!is_layer) as usize];
                    self.device.cmd_bind_descriptor_sets(
                        cmd,
                        vk::PipelineBindPoint::GRAPHICS,
                        pl,
                        0,
                        std::slice::from_ref(&b.desc_sets[fi]),
                        &[],
                    );
                    let verts = if is_layer { 50 } else { 4 };
                    self.device.cmd_draw(cmd, verts, d.instances, 0, 0);
                }
            }
            self.device.cmd_end_render_pass(cmd);
            self.device.end_command_buffer(cmd)?;
        }

        // Submit draw, invoke Wayland frame/feedback/flush, then present atomically
        let render_done = screen.render_done[img_idx as usize];
        let wait_stages = [vk::PipelineStageFlags::COLOR_ATTACHMENT_OUTPUT];
        let sub = vk::SubmitInfo::default()
            .wait_semaphores(std::slice::from_ref(&frame.img_avail))
            .wait_dst_stage_mask(&wait_stages)
            .command_buffers(std::slice::from_ref(&cmd))
            .signal_semaphores(std::slice::from_ref(&render_done));

        let present_res = {
            let q = self.queue.lock().unwrap();
            unsafe { self.device.queue_submit(*q, std::slice::from_ref(&sub), fence) }?;
            before_present();
            let present_info = vk::PresentInfoKHR::default()
                .wait_semaphores(std::slice::from_ref(&render_done))
                .swapchains(std::slice::from_ref(&screen.swapchain))
                .image_indices(std::slice::from_ref(&img_idx));
            unsafe { self.swapchain_ext.queue_present(*q, &present_info) }
        };

        screen.frame_idx = (fi + 1) % FRAMES_IN_FLIGHT;
        match present_res {
            Ok(false) if !suboptimal => Ok(()),
            Ok(_) => Err(vk::Result::SUBOPTIMAL_KHR),
            Err(e) => Err(e),
        }
    }
}

fn build_pipeline(
    device: &ash::Device,
    cache: vk::PipelineCache,
    render_pass: vk::RenderPass,
    layout: vk::PipelineLayout,
    vs: vk::ShaderModule,
    fs: vk::ShaderModule,
    spec: Option<&LayerSpecData>,
) -> Result<vk::Pipeline, String> {
    let entries = [
        vk::SpecializationMapEntry { constant_id: 0, offset: 0, size: 4 },
        vk::SpecializationMapEntry { constant_id: 1, offset: 4, size: 4 },
        vk::SpecializationMapEntry { constant_id: 2, offset: 8, size: 4 },
        vk::SpecializationMapEntry { constant_id: 3, offset: 12, size: 4 },
        vk::SpecializationMapEntry { constant_id: 4, offset: 16, size: 4 },
        vk::SpecializationMapEntry { constant_id: 5, offset: 20, size: 4 },
    ];
    let spec_bytes = spec.map(|s| unsafe {
        std::slice::from_raw_parts(s as *const LayerSpecData as *const u8, size_of::<LayerSpecData>())
    });
    let spec_info = spec_bytes.map(|data| {
        vk::SpecializationInfo::default()
            .map_entries(&entries)
            .data(data)
    });

    let mut fs_stage = vk::PipelineShaderStageCreateInfo::default()
        .stage(vk::ShaderStageFlags::FRAGMENT)
        .module(fs)
        .name(c"main");
    if let Some(ref si) = spec_info {
        fs_stage = fs_stage.specialization_info(si);
    }
    let stages = [
        vk::PipelineShaderStageCreateInfo::default()
            .stage(vk::ShaderStageFlags::VERTEX)
            .module(vs)
            .name(c"main"),
        fs_stage,
    ];
    let vert_in = vk::PipelineVertexInputStateCreateInfo::default();
    let input_asm = vk::PipelineInputAssemblyStateCreateInfo::default()
        .topology(vk::PrimitiveTopology::TRIANGLE_STRIP);
    let vp_state = vk::PipelineViewportStateCreateInfo::default()
        .viewport_count(1)
        .scissor_count(1);
    let rast = vk::PipelineRasterizationStateCreateInfo::default()
        .polygon_mode(vk::PolygonMode::FILL)
        .cull_mode(vk::CullModeFlags::NONE)
        .front_face(vk::FrontFace::CLOCKWISE)
        .line_width(1.0);
    let ms = vk::PipelineMultisampleStateCreateInfo::default()
        .rasterization_samples(vk::SampleCountFlags::TYPE_1);
    let blend_att = vk::PipelineColorBlendAttachmentState::default()
        .blend_enable(true)
        .src_color_blend_factor(vk::BlendFactor::ONE)
        .dst_color_blend_factor(vk::BlendFactor::ONE_MINUS_SRC_ALPHA)
        .color_blend_op(vk::BlendOp::ADD)
        .src_alpha_blend_factor(vk::BlendFactor::ONE)
        .dst_alpha_blend_factor(vk::BlendFactor::ONE_MINUS_SRC_ALPHA)
        .alpha_blend_op(vk::BlendOp::ADD)
        .color_write_mask(vk::ColorComponentFlags::RGBA);
    let blend = vk::PipelineColorBlendStateCreateInfo::default()
        .attachments(std::slice::from_ref(&blend_att));
    let dyn_states = [vk::DynamicState::VIEWPORT, vk::DynamicState::SCISSOR];
    let dyn_info = vk::PipelineDynamicStateCreateInfo::default().dynamic_states(&dyn_states);

    let info = vk::GraphicsPipelineCreateInfo::default()
        .stages(&stages)
        .vertex_input_state(&vert_in)
        .input_assembly_state(&input_asm)
        .viewport_state(&vp_state)
        .rasterization_state(&rast)
        .multisample_state(&ms)
        .color_blend_state(&blend)
        .dynamic_state(&dyn_info)
        .layout(layout)
        .render_pass(render_pass)
        .subpass(0);

    unsafe { device.create_graphics_pipelines(cache, std::slice::from_ref(&info), None) }
        .map(|v| v[0])
        .map_err(|(_, e)| format!("create_graphics_pipelines: {e}"))
}

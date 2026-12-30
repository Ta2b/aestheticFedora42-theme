// Rounded corners for the live wallpaper in the overview, matched to those GNOME gives its own background.
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

export const RoundedCorners = GObject.registerClass(class RoundedCorners extends Shell.GLSLEffect {
    constructor(background) { super(); this.background = background; this.lt = this.get_uniform_location('size'); this.lr = this.get_uniform_location('radius'); this.lb = this.get_uniform_location('area'); }
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, 'uniform vec2 size; uniform float radius; uniform vec4 area;',
            `vec2 p = cogl_tex_coord_in[0].st * size - area.xy - area.zw * .5, q = abs(p) - area.zw * .5 + radius;
             cogl_color_out *= clamp(1.3 - (length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius), 0., 1.);`, false);
    }
    vfunc_paint_target(...a) {
        // the visible part is the one left by the first parent that clips
        const {actor, background} = this; let p = actor.get_parent(), x = -actor.x, y = -actor.y;
        while (p && !p.clip_to_allocation) { x -= p.x; y -= p.y; p = p.get_parent(); }
        this.set_uniform_float(this.lt, 2, [actor.width, actor.height]);
        this.set_uniform_float(this.lr, 1, [background.rounded_clip_radius]);
        this.set_uniform_float(this.lb, 4, p ? [x, y, p.width, p.height] : [0, 0, actor.width, actor.height]);
        super.vfunc_paint_target(...a);
    }
});

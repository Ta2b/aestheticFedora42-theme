// Coins ronds du fond vivant dans la vue d'ensemble, calés sur ceux que GNOME donne à son propre fond.
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

export const Arrondi = GObject.registerClass(class Arrondi extends Shell.GLSLEffect {
    constructor(contenu) { super(); this.contenu = contenu; this.lt = this.get_uniform_location('taille'); this.lr = this.get_uniform_location('rayon'); this.lb = this.get_uniform_location('zone'); }
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Cogl.SnippetHook.FRAGMENT, 'uniform vec2 taille; uniform float rayon; uniform vec4 zone;',
            `vec2 p = cogl_tex_coord_in[0].st * taille - zone.xy - zone.zw * .5, q = abs(p) - zone.zw * .5 + rayon;
             cogl_color_out *= clamp(1.3 - (length(max(q, 0.)) + min(max(q.x, q.y), 0.) - rayon), 0., 1.);`, false);
    }
    vfunc_paint_target(...a) {
        // la partie visible est celle que laisse voir le premier parent qui découpe
        const {actor, contenu} = this; let p = actor.get_parent(), x = -actor.x, y = -actor.y;
        while (p && !p.clip_to_allocation) { x -= p.x; y -= p.y; p = p.get_parent(); }
        this.set_uniform_float(this.lt, 2, [actor.width, actor.height]);
        this.set_uniform_float(this.lr, 1, [contenu.rounded_clip_radius]);
        this.set_uniform_float(this.lb, 4, p ? [x, y, p.width, p.height] : [0, 0, actor.width, actor.height]);
        super.vfunc_paint_target(...a);
    }
});

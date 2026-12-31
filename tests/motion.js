// to paste before the code given to ext.sh. record(title, ms, f) runs f and lists where a window is seen, frame by frame, with the height of the top islands.
const vis = a => { const w = a.meta_window, f = w.get_frame_rect(), b = w.get_buffer_rect(), e = a.get_transformed_extents(), sx = e.size.width / b.width, sy = e.size.height / b.height; return [e.origin.x + (f.x - b.x) * sx, e.origin.y + (f.y - b.y) * sy, f.width * sx, f.height * sy].map(Math.round); };
const record = async (title, ms, f) => {
    const S = global.stage, t = GLib.get_monotonic_time, F = []; let t0 = t();
    const id = S.connect('after-paint', () => { const a = global.get_window_actors().find(a => a.meta_window.title === title); const l = b.frame?.left; F.push([Math.round((t() - t0) / 1000), a && a.visible && a.mapped ? vis(a).join(',') + ' o' + a.opacity : '-', 'isl ' + Math.round(l?.translation_y ?? 0), e.max ? 'max' : 'norm']); });
    await f(); await sleep(ms); S.disconnect(id);
    const out = []; let last = ''; for (const x of F) { const k = x.slice(1).join(' '); if (k !== last) out.push(x.join('  ')); last = k; } return out;
};
const win = title => global.get_window_actors().find(a => a.meta_window.title === title)?.meta_window;

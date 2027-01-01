//! Portable x86-64 SIMD kernels with safe runtime dispatch (AVX2 -> SSE2/SSSE3 -> scalar).
//! Compiled WITHOUT `-C target-cpu=native` so one binary runs safely on every 42 cluster CPU
//! while still executing full AVX2 throughput where available.

/// Premultiplies RGB channels in-place by A channel: `c = (c * a + 127) / 255`. Alpha is preserved.
#[inline]
pub fn premultiply_rgba_in_place(pixels: &mut [u8]) {
    debug_assert_eq!(pixels.len() % 4, 0);
    #[cfg(target_arch = "x86_64")]
    {
        if is_x86_feature_detected!("avx2") {
            // SAFETY: AVX2 support verified at runtime.
            unsafe { premultiply_rgba_avx2(pixels) };
            return;
        }
        if is_x86_feature_detected!("ssse3") {
            // SAFETY: SSSE3 support verified at runtime.
            unsafe { premultiply_rgba_ssse3(pixels) };
            return;
        }
    }
    premultiply_rgba_scalar(pixels);
}

#[inline]
pub fn premultiply_rgba_scalar(pixels: &mut [u8]) {
    for p in pixels.chunks_exact_mut(4) {
        let a = u32::from(p[3]);
        if a == 255 {
            continue;
        }
        if a == 0 {
            p[0] = 0;
            p[1] = 0;
            p[2] = 0;
            continue;
        }
        p[0] = ((u32::from(p[0]) * a + 127) / 255) as u8;
        p[1] = ((u32::from(p[1]) * a + 127) / 255) as u8;
        p[2] = ((u32::from(p[2]) * a + 127) / 255) as u8;
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
#[inline]
unsafe fn premul_block_32(
    px: core::arch::x86_64::__m256i,
    zero: core::arch::x86_64::__m256i,
    bias: core::arch::x86_64::__m256i,
    shuf_a: core::arch::x86_64::__m256i,
    alpha_mask: core::arch::x86_64::__m256i,
) -> core::arch::x86_64::__m256i {
    use core::arch::x86_64::*;
    let a_bcast = _mm256_or_si256(_mm256_shuffle_epi8(px, shuf_a), alpha_mask);
    let px_lo = _mm256_unpacklo_epi8(px, zero);
    let a_lo = _mm256_unpacklo_epi8(a_bcast, zero);
    let prod_lo = _mm256_add_epi16(_mm256_mullo_epi16(px_lo, a_lo), bias);
    let res_lo = _mm256_srli_epi16(_mm256_add_epi16(prod_lo, _mm256_srli_epi16(prod_lo, 8)), 8);

    let px_hi = _mm256_unpackhi_epi8(px, zero);
    let a_hi = _mm256_unpackhi_epi8(a_bcast, zero);
    let prod_hi = _mm256_add_epi16(_mm256_mullo_epi16(px_hi, a_hi), bias);
    let res_hi = _mm256_srli_epi16(_mm256_add_epi16(prod_hi, _mm256_srli_epi16(prod_hi, 8)), 8);

    _mm256_packus_epi16(res_lo, res_hi)
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn premultiply_rgba_avx2(pixels: &mut [u8]) {
    use core::arch::x86_64::*;
    let len = pixels.len();
    let mut ptr = pixels.as_mut_ptr();
    let end = unsafe { ptr.add(len) };
    let end64 = if len >= 64 { unsafe { ptr.add(len - 64) } } else { ptr };

    let zero = _mm256_setzero_si256();
    let bias = _mm256_set1_epi16(128);
    let shuf_a = _mm256_setr_epi8(
        3, 3, 3, -1, 7, 7, 7, -1, 11, 11, 11, -1, 15, 15, 15, -1,
        3, 3, 3, -1, 7, 7, 7, -1, 11, 11, 11, -1, 15, 15, 15, -1,
    );
    let alpha_mask = _mm256_set1_epi32(0xFF00_0000u32 as i32);

    while len >= 64 && ptr <= end64 {
        let p0 = unsafe { _mm256_loadu_si256(ptr as *const __m256i) };
        let p1 = unsafe { _mm256_loadu_si256(ptr.add(32) as *const __m256i) };
        let r0 = unsafe { premul_block_32(p0, zero, bias, shuf_a, alpha_mask) };
        let r1 = unsafe { premul_block_32(p1, zero, bias, shuf_a, alpha_mask) };
        unsafe {
            _mm256_storeu_si256(ptr as *mut __m256i, r0);
            _mm256_storeu_si256(ptr.add(32) as *mut __m256i, r1);
            ptr = ptr.add(64);
        }
    }
    if unsafe { ptr.add(32) } <= end {
        let p0 = unsafe { _mm256_loadu_si256(ptr as *const __m256i) };
        let r0 = unsafe { premul_block_32(p0, zero, bias, shuf_a, alpha_mask) };
        unsafe {
            _mm256_storeu_si256(ptr as *mut __m256i, r0);
            ptr = ptr.add(32);
        }
    }
    let rem = unsafe { end.offset_from(ptr) } as usize;
    if rem > 0 {
        premultiply_rgba_scalar(unsafe { core::slice::from_raw_parts_mut(ptr, rem) });
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "ssse3")]
unsafe fn premultiply_rgba_ssse3(pixels: &mut [u8]) {
    use core::arch::x86_64::*;
    let len = pixels.len();
    let mut ptr = pixels.as_mut_ptr();
    let end = unsafe { ptr.add(len) };
    let end16 = if len >= 16 { unsafe { ptr.add(len - 16) } } else { ptr };

    let zero = _mm_setzero_si128();
    let bias = _mm_set1_epi16(128);
    let shuf_a = _mm_setr_epi8(3, 3, 3, -1, 7, 7, 7, -1, 11, 11, 11, -1, 15, 15, 15, -1);
    let alpha_mask = _mm_set1_epi32(0xFF00_0000u32 as i32);

    while len >= 16 && ptr <= end16 {
        let px = unsafe { _mm_loadu_si128(ptr as *const __m128i) };
        let a_bcast = _mm_or_si128(_mm_shuffle_epi8(px, shuf_a), alpha_mask);
        let px_lo = _mm_unpacklo_epi8(px, zero);
        let a_lo = _mm_unpacklo_epi8(a_bcast, zero);
        let prod_lo = _mm_add_epi16(_mm_mullo_epi16(px_lo, a_lo), bias);
        let res_lo = _mm_srli_epi16(_mm_add_epi16(prod_lo, _mm_srli_epi16(prod_lo, 8)), 8);

        let px_hi = _mm_unpackhi_epi8(px, zero);
        let a_hi = _mm_unpackhi_epi8(a_bcast, zero);
        let prod_hi = _mm_add_epi16(_mm_mullo_epi16(px_hi, a_hi), bias);
        let res_hi = _mm_srli_epi16(_mm_add_epi16(prod_hi, _mm_srli_epi16(prod_hi, 8)), 8);

        unsafe {
            _mm_storeu_si128(ptr as *mut __m128i, _mm_packus_epi16(res_lo, res_hi));
            ptr = ptr.add(16);
        }
    }
    let rem = unsafe { end.offset_from(ptr) } as usize;
    if rem > 0 {
        premultiply_rgba_scalar(unsafe { core::slice::from_raw_parts_mut(ptr, rem) });
    }
}

/// Converts packed RGB24 pixels to RGBA32 with opaque alpha (`255`).
#[inline]
pub fn rgb_to_rgba_opaque(rgb: &[u8], rgba: &mut [u8]) {
    let n = rgb.len() / 3;
    debug_assert_eq!(rgba.len(), n * 4);
    #[cfg(target_arch = "x86_64")]
    {
        if is_x86_feature_detected!("ssse3") {
            // SAFETY: SSSE3 support verified at runtime.
            unsafe { rgb_to_rgba_opaque_ssse3(rgb, rgba, n) };
            return;
        }
    }
    rgb_to_rgba_opaque_scalar(rgb, rgba);
}

#[inline]
pub fn rgb_to_rgba_opaque_scalar(rgb: &[u8], rgba: &mut [u8]) {
    for (s, d) in rgb.chunks_exact(3).zip(rgba.chunks_exact_mut(4)) {
        d[0] = s[0];
        d[1] = s[1];
        d[2] = s[2];
        d[3] = 255;
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "ssse3")]
unsafe fn rgb_to_rgba_opaque_ssse3(rgb: &[u8], rgba: &mut [u8], n: usize) {
    use core::arch::x86_64::*;
    let shuf = _mm_setr_epi8(0, 1, 2, -1, 3, 4, 5, -1, 6, 7, 8, -1, 9, 10, 11, -1);
    let alpha = _mm_set1_epi32(0xFF00_0000u32 as i32);

    let mut i = 0usize;
    let mut sp = rgb.as_ptr();
    let mut dp = rgba.as_mut_ptr();
    // Process 4 pixels (12 B -> 16 B) while at least 16 B remain readable (safe unaligned load).
    while i + 6 <= n {
        unsafe {
            let v = _mm_loadu_si128(sp as *const __m128i);
            let out = _mm_or_si128(_mm_shuffle_epi8(v, shuf), alpha);
            _mm_storeu_si128(dp as *mut __m128i, out);
            sp = sp.add(12);
            dp = dp.add(16);
        }
        i += 4;
    }
    if i < n {
        rgb_to_rgba_opaque_scalar(&rgb[i * 3..], &mut rgba[i * 4..]);
    }
}

/// 2x2 box-filter downsample of an RGBA8 buffer `(w, h)` into `((w/2).max(1), (h/2).max(1))`.
#[inline]
pub fn downsample_2x2_rgba(src: &[u8], w: u32, h: u32, dst: &mut [u8]) {
    let dw = (w / 2).max(1) as usize;
    let dh = (h / 2).max(1) as usize;
    debug_assert_eq!(dst.len(), dw * dh * 4);
    #[cfg(target_arch = "x86_64")]
    {
        if is_x86_feature_detected!("avx2") {
            // SAFETY: AVX2 support verified at runtime.
            unsafe { downsample_2x2_rgba_avx2(src, w, h, dst) };
            return;
        }
        if is_x86_feature_detected!("ssse3") {
            // SAFETY: SSSE3 support verified at runtime.
            unsafe { downsample_2x2_rgba_ssse3(src, w, h, dst) };
            return;
        }
    }
    downsample_2x2_rgba_scalar(src, w, h, dst);
}

#[inline]
pub fn downsample_2x2_rgba_scalar(src: &[u8], w: u32, h: u32, dst: &mut [u8]) {
    let (w, h) = (w as usize, h as usize);
    let (dw, dh) = ((w / 2).max(1), (h / 2).max(1));
    let stride = w * 4;
    for y in 0..dh {
        let y0 = (y * 2).min(h - 1);
        let y1 = (y0 + 1).min(h - 1);
        let r0 = y0 * stride;
        let r1 = y1 * stride;
        let doff = y * dw * 4;
        for x in 0..dw {
            let x0 = (x * 2).min(w - 1) * 4;
            let x1 = ((x * 2 + 1).min(w - 1)) * 4;
            let di = doff + x * 4;
            for c in 0..4 {
                let s = u32::from(src[r0 + x0 + c])
                    + u32::from(src[r0 + x1 + c])
                    + u32::from(src[r1 + x0 + c])
                    + u32::from(src[r1 + x1 + c]);
                dst[di + c] = ((s + 2) >> 2) as u8;
            }
        }
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn downsample_2x2_rgba_avx2(src: &[u8], w: u32, h: u32, dst: &mut [u8]) {
    use core::arch::x86_64::*;
    let (w, h) = (w as usize, h as usize);
    let (dw, dh) = ((w / 2).max(1), (h / 2).max(1));
    let stride = w * 4;
    let dw_avx4 = (w / 8) * 4;
    let dw_avx8 = (w / 16) * 8;

    let shuf_even = _mm256_setr_epi8(
        0, 1, 2, 3, 8, 9, 10, 11, -1, -1, -1, -1, -1, -1, -1, -1,
        0, 1, 2, 3, 8, 9, 10, 11, -1, -1, -1, -1, -1, -1, -1, -1,
    );
    let shuf_odd = _mm256_setr_epi8(
        4, 5, 6, 7, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1,
        4, 5, 6, 7, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1,
    );
    let pack_idx = _mm256_setr_epi32(0, 1, 4, 5, 2, 3, 6, 7);

    let src_base = src.as_ptr();
    let dst_base = dst.as_mut_ptr();

    for y in 0..dh {
        let y0 = (y * 2).min(h - 1);
        let y1 = (y0 + 1).min(h - 1);
        let mut r0 = unsafe { src_base.add(y0 * stride) };
        let mut r1 = unsafe { src_base.add(y1 * stride) };
        let mut dp = unsafe { dst_base.add(y * dw * 4) };
        let d_end8 = unsafe { dp.add(dw_avx8 * 4) };
        let d_end4 = unsafe { dp.add(dw_avx4 * 4) };
        let d_end = unsafe { dp.add(dw * 4) };

        while dp < d_end8 {
            unsafe {
                let a0 = _mm256_loadu_si256(r0 as *const __m256i);
                let b0 = _mm256_loadu_si256(r1 as *const __m256i);
                let a1 = _mm256_loadu_si256(r0.add(32) as *const __m256i);
                let b1 = _mm256_loadu_si256(r1.add(32) as *const __m256i);

                let v0 = _mm256_avg_epu8(a0, b0);
                let v1 = _mm256_avg_epu8(a1, b1);

                let h0 = _mm256_avg_epu8(
                    _mm256_shuffle_epi8(v0, shuf_even),
                    _mm256_shuffle_epi8(v0, shuf_odd),
                );
                let h1 = _mm256_avg_epu8(
                    _mm256_shuffle_epi8(v1, shuf_even),
                    _mm256_shuffle_epi8(v1, shuf_odd),
                );

                let p0 = _mm256_castsi256_si128(_mm256_permutevar8x32_epi32(h0, pack_idx));
                let p1 = _mm256_castsi256_si128(_mm256_permutevar8x32_epi32(h1, pack_idx));
                _mm_storeu_si128(dp as *mut __m128i, p0);
                _mm_storeu_si128(dp.add(16) as *mut __m128i, p1);

                r0 = r0.add(64);
                r1 = r1.add(64);
                dp = dp.add(32);
            }
        }
        if dp < d_end4 {
            unsafe {
                let a0 = _mm256_loadu_si256(r0 as *const __m256i);
                let b0 = _mm256_loadu_si256(r1 as *const __m256i);
                let v0 = _mm256_avg_epu8(a0, b0);
                let h0 = _mm256_avg_epu8(
                    _mm256_shuffle_epi8(v0, shuf_even),
                    _mm256_shuffle_epi8(v0, shuf_odd),
                );
                let p0 = _mm256_castsi256_si128(_mm256_permutevar8x32_epi32(h0, pack_idx));
                _mm_storeu_si128(dp as *mut __m128i, p0);
                r0 = r0.add(32);
                r1 = r1.add(32);
                dp = dp.add(16);
            }
        }
        let mut x = dw_avx4;
        while dp < d_end {
            let x0 = (x * 2).min(w - 1) * 4;
            let x1 = ((x * 2 + 1).min(w - 1)) * 4;
            unsafe {
                let s0 = src_base.add(y0 * stride);
                let s1 = src_base.add(y1 * stride);
                for c in 0..4 {
                    let s = u32::from(*s0.add(x0 + c))
                        + u32::from(*s0.add(x1 + c))
                        + u32::from(*s1.add(x0 + c))
                        + u32::from(*s1.add(x1 + c));
                    *dp.add(c) = ((s + 2) >> 2) as u8;
                }
                dp = dp.add(4);
            }
            x += 1;
        }
        let _ = (r0, r1);
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "ssse3")]
unsafe fn downsample_2x2_rgba_ssse3(src: &[u8], w: u32, h: u32, dst: &mut [u8]) {
    use core::arch::x86_64::*;
    let (w, h) = (w as usize, h as usize);
    let (dw, dh) = ((w / 2).max(1), (h / 2).max(1));
    let stride = w * 4;
    let dw_sse = (w / 4) * 2;
    let shuf_even = _mm_setr_epi8(0, 1, 2, 3, 8, 9, 10, 11, -1, -1, -1, -1, -1, -1, -1, -1);
    let shuf_odd = _mm_setr_epi8(4, 5, 6, 7, 12, 13, 14, 15, -1, -1, -1, -1, -1, -1, -1, -1);

    let src_base = src.as_ptr();
    let dst_base = dst.as_mut_ptr();
    for y in 0..dh {
        let y0 = (y * 2).min(h - 1);
        let y1 = (y0 + 1).min(h - 1);
        let mut r0 = unsafe { src_base.add(y0 * stride) };
        let mut r1 = unsafe { src_base.add(y1 * stride) };
        let mut dp = unsafe { dst_base.add(y * dw * 4) };
        let d_end_sse = unsafe { dp.add(dw_sse * 4) };
        let d_end = unsafe { dp.add(dw * 4) };
        while dp < d_end_sse {
            unsafe {
                let a = _mm_loadu_si128(r0 as *const __m128i);
                let b = _mm_loadu_si128(r1 as *const __m128i);
                let v = _mm_avg_epu8(a, b);
                let h = _mm_avg_epu8(_mm_shuffle_epi8(v, shuf_even), _mm_shuffle_epi8(v, shuf_odd));
                _mm_storel_epi64(dp as *mut __m128i, h);
                r0 = r0.add(16);
                r1 = r1.add(16);
                dp = dp.add(8);
            }
        }
        let mut x = dw_sse;
        while dp < d_end {
            let x0 = (x * 2).min(w - 1) * 4;
            let x1 = ((x * 2 + 1).min(w - 1)) * 4;
            unsafe {
                let s0 = src_base.add(y0 * stride);
                let s1 = src_base.add(y1 * stride);
                for c in 0..4 {
                    let s = u32::from(*s0.add(x0 + c))
                        + u32::from(*s0.add(x1 + c))
                        + u32::from(*s1.add(x0 + c))
                        + u32::from(*s1.add(x1 + c));
                    *dp.add(c) = ((s + 2) >> 2) as u8;
                }
                dp = dp.add(4);
            }
            x += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alpha_identity_exact_for_all_u8() {
        for a in 0u32..=255 {
            let p = a * 255 + 128;
            assert_eq!((p + (p >> 8)) >> 8, a);
        }
    }

    #[test]
    fn premultiply_matches_scalar_all_paths() {
        let mut base = Vec::with_capacity(65536 * 4);
        for c in 0u8..=255 {
            for a in 0u8..=255 {
                base.extend_from_slice(&[c, c.wrapping_mul(3), 255 - c, a]);
            }
        }
        // Test unaligned/odd tail lengths too
        for extra in [0usize, 4, 8, 12, 20, 32, 36] {
            let n = base.len().min(4096) + extra;
            let mut want = base[..n].to_vec();
            let mut got = base[..n].to_vec();
            premultiply_rgba_scalar(&mut want);
            premultiply_rgba_in_place(&mut got);
            for (i, (w, g)) in want.iter().zip(&got).enumerate() {
                assert!(w.abs_diff(*g) <= 1, "mismatch at {i}: want={w}, got={g}");
            }
        }
    }

    #[test]
    fn rgb_to_rgba_matches_scalar() {
        for n in [0usize, 1, 3, 4, 5, 7, 15, 64, 103] {
            let rgb: Vec<u8> = (0..n * 3).map(|i| (i * 37) as u8).collect();
            let mut want = vec![0u8; n * 4];
            let mut got = vec![0u8; n * 4];
            rgb_to_rgba_opaque_scalar(&rgb, &mut want);
            rgb_to_rgba_opaque(&rgb, &mut got);
            assert_eq!(want, got, "mismatch for n={n}");
        }
    }

    #[test]
    fn downsample_matches_scalar_even_and_odd() {
        for (w, h) in [(1u32, 1), (2, 2), (7, 5), (16, 8), (33, 19), (64, 32), (101, 57)] {
            let src: Vec<u8> = (0..(w * h * 4) as usize).map(|i| (i * 29 + 7) as u8).collect();
            let dw = (w / 2).max(1) as usize;
            let dh = (h / 2).max(1) as usize;
            let mut want = vec![0u8; dw * dh * 4];
            let mut got = vec![0u8; dw * dh * 4];
            downsample_2x2_rgba_scalar(&src, w, h, &mut want);
            downsample_2x2_rgba(&src, w, h, &mut got);
            for (i, (wv, gv)) in want.iter().zip(&got).enumerate() {
                // pavgb rounds twice so max diff vs exact 4-sum average is 1 LSB
                assert!(wv.abs_diff(*gv) <= 1, "{w}x{h} idx={i}: want={wv}, got={gv}");
            }
        }
    }
}

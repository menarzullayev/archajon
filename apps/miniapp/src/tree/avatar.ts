// Profile photos inside the friends' balls (owner decision 32): fetched with the session token, painted into a
// round, warm-toned canvas texture with a thin gold rim. Loading is async and never blocks the tree.
import * as THREE from 'three';
import { getToken } from '../api/session.ts';
import { API_BASE } from '../config.ts';

export interface AvatarImage { image: CanvasImageSource; width: number; height: number; close?: (() => void) | undefined }
export interface AvatarDeps {
  fetch?: typeof fetch | undefined;
  baseUrl?: string | undefined;
  token?: (() => string | null) | undefined;
  loadImage?: ((blob: Blob) => Promise<AvatarImage | null>) | undefined;
  createCanvas?: (() => HTMLCanvasElement) | undefined;
  createTexture?: ((canvas: HTMLCanvasElement) => THREE.Texture) | undefined;
}
export interface FriendAvatar { photo?: string | null | undefined; hidden?: boolean | undefined }
export type BallContent = 'photo' | 'letter' | 'anon';

/** What a ball shows: the photo when its texture arrived, the first letter otherwise, and nothing for a hidden name. */
export function ballContent(friend: FriendAvatar, texture: THREE.Texture | null | undefined): BallContent {
  if (friend.hidden) return 'anon';
  return texture ? 'photo' : 'letter';
}

/** The uppercase first letter of a friend's name, for the gold ball fallback. */
export function firstLetter(label: string): string {
  const ch = [...label.trim()][0];
  return ch ? ch.toLocaleUpperCase() : '?';
}

export function avatarUrl(photo: string, baseUrl?: string): string {
  if (/^(https?:|blob:|data:)/i.test(photo)) return photo;
  const base = (baseUrl ?? API_BASE ?? (typeof location !== 'undefined' ? location.origin : '')).replace(/\/$/, '');
  const path = photo.startsWith('/') ? photo : `/${photo}`;
  return `${base}${path}`;
}

export async function fetchAvatarBlob(photo: string, deps: AvatarDeps = {}): Promise<Blob | null> {
  try {
    const f = deps.fetch ?? fetch;
    const token = (deps.token ?? getToken)();
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await f(avatarUrl(photo, deps.baseUrl), { headers });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

async function decodeImage(blob: Blob, deps: AvatarDeps): Promise<AvatarImage | null> {
  if (deps.loadImage) return deps.loadImage(blob);
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { image: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch { /* fall back to an object URL and an Image element */ }
  }
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    return { image: img, width: img.naturalWidth || img.width || 1, height: img.naturalHeight || img.height || 1 };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draws the photo as a circle with a thin gold rim and a slightly warm tone, so it blends with the gold ball.
 *  `rim` is the rim width as a fraction of the ball's diameter (2 px on a 38 px ball is ~0.0526). */
export function paintAvatar(ctx: CanvasRenderingContext2D, image: CanvasImageSource, size: number, iw: number, ih: number, rim = 0.06): void {
  const rimPx = Math.max(1.5, size * rim);
  const r = size / 2 - rimPx / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
  ctx.clip();
  const scale = Math.max(size / Math.max(iw, 1), size / Math.max(ih, 1));
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(image, (size - dw) / 2, (size - dh) / 2, dw, dh);
  ctx.globalCompositeOperation = 'soft-light';
  ctx.fillStyle = 'rgba(253,187,65,0.16)';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
  ctx.lineWidth = rimPx;
  ctx.strokeStyle = '#fdbb41';
  ctx.stroke();
}

export async function loadAvatarTexture(photo: string, opts: { size?: number | undefined; rim?: number | undefined; deps?: AvatarDeps | undefined } = {}): Promise<THREE.Texture | null> {
  const deps = opts.deps ?? {};
  const blob = await fetchAvatarBlob(photo, deps);
  if (!blob) return null;
  const decoded = await decodeImage(blob, deps);
  if (!decoded) return null;
  try {
    const size = opts.size ?? 128;
    const canvas = deps.createCanvas ? deps.createCanvas() : document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return null;
    paintAvatar(ctx, decoded.image, size, decoded.width, decoded.height, opts.rim);
    const tex = deps.createTexture ? deps.createTexture(canvas) : new THREE.CanvasTexture(canvas);
    if (tex instanceof THREE.CanvasTexture) {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
    }
    return tex;
  } catch {
    return null;
  } finally {
    decoded.close?.();
  }
}

/** Loads a friend's photo texture; hidden names and friends without a photo request nothing. */
export async function loadFriendAvatar(friend: FriendAvatar, opts: { size?: number | undefined; rim?: number | undefined; deps?: AvatarDeps | undefined } = {}): Promise<THREE.Texture | null> {
  if (friend.hidden || !friend.photo) return null;
  return loadAvatarTexture(friend.photo, opts);
}

/** A small transparent canvas texture with the first letter of the name, drawn over the gold ball while the photo loads or fails. */
export function letterTexture(label: string, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const tex = new THREE.CanvasTexture(canvas);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (ctx) {
    const letter = firstLetter(label);
    ctx.clearRect(0, 0, size, size);
    ctx.font = `900 ${Math.round(size * 0.62)}px "Nunito Variable", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, size * 0.04);
    ctx.strokeStyle = 'rgba(255,240,200,0.75)';
    ctx.fillStyle = '#3a2400';
    ctx.strokeText(letter, size / 2, size / 2 + size * 0.02);
    ctx.fillText(letter, size / 2, size / 2 + size * 0.02);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** An answer's ornament: an emoji on a dark glass ball with a gold rim (on the gold ball the glow washes its colours out). */
export function glyphTexture(glyph: string, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const tex = new THREE.CanvasTexture(canvas);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (ctx) {
    const c = size / 2;
    const glass = ctx.createRadialGradient(c * 0.7, c * 0.6, size * 0.04, c, c, c);
    glass.addColorStop(0, '#1d6a66'); glass.addColorStop(0.6, '#0a3a39'); glass.addColorStop(1, '#04201f');
    ctx.fillStyle = glass; ctx.beginPath(); ctx.arc(c, c, c - 1, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = size * 0.06; ctx.strokeStyle = '#fdbb41'; ctx.beginPath(); ctx.arc(c, c, c - size * 0.035, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `${Math.round(size * 0.58)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff'; ctx.fillText(glyph, c, c + size * 0.04);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

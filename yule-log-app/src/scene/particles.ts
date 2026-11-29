// Lightweight particle pool for sparks, ash, soot, smoke, crumbs, coloured flames and magic dust.

import { glowSprite } from "./textures";
import { clamp, noise1, rand } from "@/engine/math";

export type PType = "spark" | "ember" | "ash" | "soot" | "smoke" | "crumb" | "dyeflame" | "dust" | "char";

export type Particle = {
  type: PType;
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number;
  rot: number; vr: number;
  r: number; g: number; b: number;
  seed: number;
  floor: number; // y at which it rests (crumbs)
};

const MAX = 1400;

export class Particles {
  list: Particle[] = [];

  spawn(p: Partial<Particle> & { type: PType; x: number; y: number }) {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({
      vx: 0, vy: 0, life: 0, max: 1, size: 2, rot: rand(0, 6.28), vr: 0, r: 255, g: 160, b: 60, seed: Math.random() * 100, floor: 1e9,
      ...p,
    } as Particle);
  }

  update(dt: number, t: number, draft: number) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life += dt;
      if (p.life >= p.max) { L.splice(i, 1); continue; }
      const curl = noise1(p.seed + t * 1.3);
      switch (p.type) {
        case "spark":
        case "ember":
          p.vy -= (p.type === "spark" ? 140 : 60) * dt; // buoyancy
          p.vx += curl * 220 * dt + draft * 40 * dt;
          p.vx *= 1 - 1.2 * dt; p.vy *= 1 - 0.9 * dt;
          break;
        case "ash":
          p.vy -= 18 * dt * (1 - p.life / p.max) - 10 * dt * (p.life / p.max);
          p.vx += curl * 60 * dt;
          p.vx *= 1 - 0.8 * dt; p.vy *= 1 - 0.6 * dt;
          p.rot += p.vr * dt;
          break;
        case "soot":
          p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 1.6 * dt;
          p.vy += 6 * dt;
          p.size += 26 * dt;
          break;
        case "smoke":
          p.vy -= 14 * dt; p.vx += curl * 20 * dt;
          p.size += 14 * dt;
          break;
        case "crumb":
          if (p.y < p.floor) { p.vy += 900 * dt; p.rot += p.vr * dt; }
          else { p.y = p.floor; p.vx *= 0.8; p.vy = p.vy > 60 ? -p.vy * 0.3 : 0; }
          break;
        case "dyeflame":
          p.vy -= 160 * dt; p.vx += curl * 120 * dt; p.size *= 1 - 0.6 * dt;
          break;
        case "dust":
          p.vy += 45 * dt; p.vx += curl * 30 * dt; p.vx *= 1 - dt;
          break;
        case "char":
          p.vy -= 26 * dt; p.vx += curl * 50 * dt; p.rot += p.vr * dt;
          break;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** Lit (non-emissive) particles: soot, smoke, ash, crumbs. Drawn before lighting is applied. */
  drawAlbedo(c: CanvasRenderingContext2D) {
    for (const p of this.list) {
      const k = p.life / p.max;
      if (p.type === "crumb") {
        c.globalAlpha = 1 - clamp((k - 0.85) / 0.15);
        c.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
        c.restore();
      } else if (p.type === "ash" || p.type === "char") {
        c.globalAlpha = Math.sin(Math.PI * k) * 0.9;
        c.fillStyle = p.type === "ash" ? "#8d857e" : "#1a1310";
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, Math.abs(Math.sin(p.rot * 1.7)) * 0.8 + 0.2);
        c.beginPath(); c.moveTo(-p.size, 0); c.lineTo(0, -p.size * 0.6); c.lineTo(p.size, 0.3 * p.size); c.lineTo(0, p.size * 0.5); c.closePath(); c.fill();
        c.restore();
      }
    }
    c.globalAlpha = 1;
  }

  /** Soot and smoke are drawn with normal alpha over the lit layer (they absorb light). */
  drawSmoke(c: CanvasRenderingContext2D) {
    for (const p of this.list) {
      if (p.type !== "soot" && p.type !== "smoke") continue;
      const k = p.life / p.max;
      const a = (p.type === "soot" ? 0.55 : 0.22) * Math.sin(Math.PI * Math.min(1, k * 1.4 + 0.1)) * (1 - k);
      const spr = glowSprite(p.r, p.g, p.b, 64, 0.05);
      c.globalAlpha = clamp(a);
      c.drawImage(spr, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    }
    c.globalAlpha = 1;
  }

  /** Emissive particles, additive. */
  drawGlow(c: CanvasRenderingContext2D, t: number) {
    c.globalCompositeOperation = "lighter";
    for (const p of this.list) {
      const k = p.life / p.max;
      if (p.type === "spark" || p.type === "ember") {
        const tw = 0.65 + 0.35 * Math.sin(t * 30 + p.seed * 10);
        const fade = Math.pow(1 - k, 1.4) * tw;
        // colour cools as it rises: yellow-white -> orange -> deep red
        const r = 255, g = Math.round(220 * (1 - k) + 60 * k), b = Math.round(120 * (1 - k * 1.5));
        const spr = glowSprite(r, g, Math.max(0, b), 32, 0.15);
        const s = p.size * (p.type === "ember" ? 3.2 : 2.4);
        c.globalAlpha = clamp(fade);
        c.drawImage(spr, p.x - s, p.y - s, s * 2, s * 2);
        // short motion streak
        c.strokeStyle = `rgba(255,${g},80,${clamp(fade * 0.8)})`;
        c.lineWidth = p.size * 0.7;
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); c.stroke();
      } else if (p.type === "dyeflame") {
        const spr = glowSprite(p.r, p.g, p.b, 64, 0.3);
        const s = p.size;
        c.globalAlpha = clamp(Math.sin(Math.PI * k) * 0.9);
        c.drawImage(spr, p.x - s * 0.6, p.y - s * 1.3, s * 1.2, s * 2.6);
      } else if (p.type === "dust") {
        const tw = 0.5 + 0.5 * Math.sin(t * 18 + p.seed * 7);
        const spr = glowSprite(p.r, p.g, p.b, 32, 0.2);
        const s = p.size * (1.5 + tw);
        c.globalAlpha = clamp((1 - k) * tw);
        c.drawImage(spr, p.x - s, p.y - s, s * 2, s * 2);
      } else if (p.type === "char") {
        // glowing edge on burning paper scraps
        const spr = glowSprite(255, 110, 30, 32, 0.2);
        const s = p.size * 1.2;
        c.globalAlpha = clamp((1 - k * 1.8) * 0.8);
        if (c.globalAlpha > 0) c.drawImage(spr, p.x - s, p.y - s, s * 2, s * 2);
      }
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }
}

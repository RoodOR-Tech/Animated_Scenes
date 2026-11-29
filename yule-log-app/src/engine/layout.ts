// Scene geometry in "core units". The core composition is 1520 x 1080 units centred on (0,0), y down.
// Any extra screen area (ultrawide, tall phones) is filled by extending the wall and floor procedurally.

export const CORE_W = 1520;
export const CORE_H = 1080;

export const G = {
  floorY: 400, // hearth front face meets the floorboards
  hearth: { x0: -545, x1: 640, top: 296, lip: 338, bottom: 400 },
  opening: { x0: -318, x1: 318, top: -112, bottom: 300, arch: 26 },
  back: { x0: -214, x1: 214, top: -62, bottom: 262 },
  surround: { x0: -486, x1: 486 },
  breast: { x0: -438, x1: 438 },
  mantel: { x0: -575, x1: 575, top: -305, front: -294, bottom: -236 },
  stack: { x0: -830, x1: -548, top: -214, bottom: 400 },
  logs: { cx: 0, x0: -215, x1: 215, top: 168, bottom: 292 },
  fire: { x0: -300, x1: 300, top: -330, bottom: 300 },
  plate: { x: 468, y: 322, rx: 74, ry: 22 },
  milk: { x: 572, y: 318 },
  candle: { x: -372, y: 520, w: 78, h: 170 },
  stockingHooks: [-352, -118, 118, 352],
  stockingTop: -238,
};

export class Layout {
  /** device pixels per core unit */
  s = 1;
  /** canvas size in device px */
  w = 1;
  h = 1;
  /** half extents in units */
  halfW = CORE_W / 2;
  halfH = CORE_H / 2;

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    // Fit the height of the core composition; on narrow / portrait screens fit a slightly cropped width
    // (log stack and milk glass may be trimmed) rather than shrinking the fireplace to a postage stamp.
    this.s = Math.min(h / CORE_H, w / 1180);
    const s = this.s;
    this.halfW = w / (2 * s);
    this.halfH = h / (2 * s);
  }
  /** unit -> device px */
  X(x: number) { return this.w / 2 + x * this.s; }
  Y(y: number) { return this.h / 2 + y * this.s; }
  /** device px -> unit */
  ux(px: number) { return (px - this.w / 2) / this.s; }
  uy(py: number) { return (py - this.h / 2) / this.s; }
  /** apply unit transform to a 2D context */
  apply(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) {
    ctx.setTransform(this.s, 0, 0, this.s, this.w / 2, this.h / 2);
  }
  get left() { return -this.halfW; }
  get right() { return this.halfW; }
  get top() { return -this.halfH; }
  get bottom() { return this.halfH; }
}

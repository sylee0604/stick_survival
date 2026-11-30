export class Input {
  readonly keys = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  autoFire = false;
  private pressed: string[] = [];

  constructor(private readonly el: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    el.addEventListener('mousemove', this.onMove);
    el.addEventListener('mousedown', this.onDown);
    window.addEventListener('mouseup', this.onUp);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (['Space', 'F3', 'F4', 'Tab'].includes(e.code)) e.preventDefault();
    if (!e.repeat) this.pressed.push(e.code);
    this.keys.add(e.code);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onBlur = () => {
    this.keys.clear();
    this.mouseDown = false;
  };
  private onMove = (e: MouseEvent) => {
    const r = this.el.getBoundingClientRect();
    this.mouseX = e.clientX - r.left;
    this.mouseY = e.clientY - r.top;
  };
  private onDown = (e: MouseEvent) => {
    if (e.button === 0) this.mouseDown = true;
    this.onMove(e);
  };
  private onUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseDown = false;
  };

  /** 이번 프레임에 새로 눌린 키 목록을 꺼낸다 */
  consumePressed(): string[] {
    const p = this.pressed;
    this.pressed = [];
    return p;
  }

  moveAxis(): [number, number] {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    const l = Math.hypot(x, y);
    return l > 0 ? [x / l, y / l] : [0, 0];
  }

  get firing(): boolean {
    return this.mouseDown || this.autoFire;
  }
}

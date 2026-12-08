type StyleOf = (el: Element) => Partial<Pick<CSSStyleDeclaration, 'cursor' | 'userSelect' | 'webkitUserSelect' | 'touchAction' | 'overflowX' | 'overflowY'>> | null;

export const DRAG_SCROLL_THRESHOLD: number;
export const DRAG_SCROLL_EXEMPT_SELECTOR: string;
export function hasOwnText(el: Node | null | undefined): boolean;
export function isDragScrollExempt(target: EventTarget | null, styleOf?: StyleOf): boolean;
export function scrollContainerOf(target: EventTarget | null, styleOf?: StyleOf, scrollingElement?: Element | null): { el: Element; x: boolean; y: boolean } | null;
export function onScrollbar(el: EventTarget | null, clientX: number, clientY: number): boolean;
export interface DragScroll {
  down(e: MouseEvent): boolean;
  move(e: MouseEvent): boolean;
  up(): boolean;
  state(): { armed: boolean; engaged: boolean };
}
export function createDragScroll(options?: {
  styleOf?: StyleOf;
  scrollingElement?: () => Element | null;
  onEngage?: () => void;
  onRelease?: () => void;
  threshold?: number;
}): DragScroll;

// src/components/tabs/indicator.ts
import { TabComponent } from './types';
import { PREFIX } from "../../core/config";
import { effectiveZoom } from "../../core/dom/zoom";

/**
 * Configuration for tab indicator
 */
export interface TabIndicatorConfig {
  /** Height of the indicator in pixels */
  height?: number;
  /** Width strategy - fixed size or dynamic based on tab width */
  widthStrategy?: 'fixed' | 'dynamic' | 'content' | 'auto';
  /** Fixed width in pixels when using fixed strategy */
  fixedWidth?: number;
  /** Animation duration in milliseconds */
  animationDuration?: number;
  /** Animation timing function */
  animationTiming?: string;
  /** Whether to show the indicator */
  visible?: boolean;
  /** CSS class prefix */
  prefix?: string;
  /** Custom color for the indicator */
  color?: string;
  /** Tabs variant (primary or secondary) */
  variant?: string;
}

/**
 * Tab indicator API
 */
export interface TabIndicator {
  /** The indicator DOM element */
  element: HTMLElement;
  /** Move the indicator to a specific tab */
  moveToTab: (tab: TabComponent, immediate?: boolean) => void;
  /** Show the indicator */
  show: () => void;
  /** Hide the indicator */
  hide: () => void;
  /** Set indicator color */
  setColor: (color: string) => void;
  /** Update indicator position (e.g. after resize) */
  update: () => void;
  /** Destroy the indicator and clean up */
  destroy: () => void;
}

/**
 * Default configuration for tab indicator
 */
const DEFAULT_CONFIG: TabIndicatorConfig = {
  widthStrategy: 'auto', // Changed to 'auto' to match variant behavior
  fixedWidth: 40,
  visible: true,
  get prefix() { return PREFIX; },
  variant: 'primary',
};

// m3.material.io tabs specs: the primary indicator is 3dp and "inset 2dp on each
// side" of its content, at least 24dp long; the secondary one is 2dp (Compose's
// SecondaryIndicator takes the primary 3dp; the site wins).
const PRIMARY_HEIGHT = 3;
const SECONDARY_HEIGHT = 2;
const PRIMARY_INSET = 2;
const MIN_LENGTH = 24;

const anchors = new WeakMap<Document, boolean>();

// Syntax alone misses engines that use the wrong RTL scroll origin or jump
// when an anchor changes hands. Sample the middle of a long transition now.
function anchorSupport(doc: Document): boolean | null {
  const cached = anchors.get(doc);
  if (cached !== undefined) return cached;
  const css = doc.defaultView?.CSS;
  if (!css?.supports || !doc.body) return null;
  if (!css.supports("anchor-name: --a")) return false;
  const host = doc.createElement("div");
  host.style.cssText = "position:fixed;top:0;left:0;visibility:hidden";
  const row = doc.createElement("div");
  row.style.cssText = "display:flex;position:relative;direction:rtl;overflow:auto;scrollbar-width:none;width:100px;height:24px";
  const a = doc.createElement("div");
  const b = doc.createElement("div");
  const indicator = doc.createElement("div");
  const name = `--${PREFIX}-tabs-probe`;
  a.style.cssText = `flex:none;width:40px;anchor-name:${name}`;
  b.style.cssText = "flex:none;width:80px";
  indicator.style.cssText = `position:absolute;top:0;height:3px;position-anchor:${name};` +
    "width:max(24px,calc(anchor-size(width) - 4px));left:calc(anchor(center) - 0.5 * max(24px,anchor-size(width) - 4px));" +
    "transition:left 100s linear -50s,width 100s linear -50s";
  row.append(a, b, indicator);
  host.attachShadow({ mode: "closed" }).append(row);
  try {
    doc.body.append(host);
    const initial = row.getBoundingClientRect();
    if (!initial.width) return null;
    a.style.removeProperty("anchor-name");
    b.style.setProperty("anchor-name", name);
    const middle = indicator.getBoundingClientRect();
    // The target centres are 80 and 20, and their inset widths are 36 and 76.
    const scale = initial.width / 100;
    const supported = Math.abs(middle.left + middle.width / 2 - initial.left - 50 * scale) < scale &&
      Math.abs(middle.width - 56 * scale) < scale;
    anchors.set(doc, supported);
    return supported;
  } finally {
    host.remove();
  }
}

/**
 * Creates a tab indicator component
 * @param config - Indicator configuration
 * @returns Tab indicator instance
 */
export const createTabIndicator = (config: TabIndicatorConfig = {}): TabIndicator => {
  // Merge with default config
  const mergedConfig = { ...DEFAULT_CONFIG, ...config };
  const prefix = mergedConfig.prefix || PREFIX;
  
  // Create indicator element
  const element = document.createElement('div');
  element.className = `${prefix}-tabs__indicator`;
  // The stylesheet moves the indicator on the default spatial spring. An app that
  // passes a duration or an easing gets that instead.
  // An unlaid-out document and the server keep the stylesheet's first paint.
  let anchor = anchorSupport(element.ownerDocument);
  const strategy = mergedConfig.widthStrategy ?? 'auto';
  const custom = mergedConfig.animationDuration !== undefined || mergedConfig.animationTiming !== undefined;
  const motion = (property: string): string =>
    `${property} ${mergedConfig.animationDuration ?? 250}ms ${mergedConfig.animationTiming ?? 'cubic-bezier(0.4, 0, 0.2, 1)'}`;
  const setPath = () => {
    if (anchor === false) element.setAttribute("data-measured", "");
    element.style.transition = custom ? `${motion(anchor === false ? 'transform' : 'left')}, ${motion('width')}` : '';
  };
  setPath();
  element.style.height = `${mergedConfig.height ?? (mergedConfig.variant === 'secondary' ? SECONDARY_HEIGHT : PRIMARY_HEIGHT)}px`;
  if (strategy !== 'auto') element.classList.add(`${prefix}-tabs__indicator--${strategy}`);
  if (strategy === 'fixed' || strategy === 'content') {
    element.style.setProperty(`--${prefix}-tabs-indicator-width`, `${mergedConfig.fixedWidth || 40}px`);
  }
  
  // Set initial visibility
  if (mergedConfig.visible === false) {
    element.style.opacity = '0';
  }
  // Accepted and never read; only setColor() coloured it.
  if (mergedConfig.color) {
    element.style.backgroundColor = mergedConfig.color;
  }
  
  // Track current tab to be able to update on resize
  let currentTab: TabComponent | null = null;

  const indicatorContent = (tab: TabComponent): HTMLElement | null => {
    const label = tab.element.querySelector<HTMLElement>(`.${prefix}-button__text`);
    return label && tab.element.classList.contains(`${prefix}-tab--text-only`)
      ? label.closest<HTMLElement>(`.${prefix}-badge__wrapper`) ?? label
      : label;
  };
  
  /**
   * Calculates indicator width based on strategy and variant
   * @param tab - Target tab
   * @returns Width in pixels
   */
  const calculateWidth = (tab: TabComponent, zoom: number): number => {
    // Use auto strategy to determine based on variant
    if (mergedConfig.widthStrategy === 'auto') {
      // For secondary tabs, use full tab width
      if (mergedConfig.variant === 'secondary') {
        return tab.element.offsetWidth;
      }
      
      // For primary tabs (default), use the label group width
      const textElement = indicatorContent(tab);
      
      if (textElement) {
        return Math.max(textElement.getBoundingClientRect().width / zoom - 2 * PRIMARY_INSET, MIN_LENGTH);
      }
      
      // Fallback to dynamic if text element not found
      return Math.max(tab.element.offsetWidth / 2, 30);
    }
    
    // Handle other strategies when explicitly set
    switch (mergedConfig.widthStrategy) {
      case 'dynamic':
        return Math.max(tab.element.offsetWidth / 2, 30);
      case 'content':
        // Try to match content width
        const text = mergedConfig.variant === 'secondary'
          ? tab.element.querySelector(`.${prefix}-button__text`)
          : indicatorContent(tab);
        if (text) {
          return Math.max(text.clientWidth, 30);
        }
        return mergedConfig.fixedWidth || 40;
      case 'fixed':
      default:
        return mergedConfig.fixedWidth || 40;
    }
  };
  
  /**
   * Gets the direct DOM position for a tab element
   * @param tabElement - The tab element
   * @returns {Object} Position information
   */
  const getTabPosition = (tabElement: HTMLElement, zoom: number): { left: number, width: number } => {
    // Find the scroll container (should be the parent of the tab)
    const scrollContainer = tabElement.parentElement;
    if (!scrollContainer) {
      console.error('Tab has no parent element, cannot position indicator');
      return { left: 0, width: tabElement.offsetWidth };
    }
    
    // Get positions using getBoundingClientRect for most accurate values
    const tabRect = tabElement.getBoundingClientRect();
    const containerRect = scrollContainer.getBoundingClientRect();
    
    // Calculate position in the scrolled content, which carries the indicator
    return {
      left: (tabRect.left - containerRect.left) / zoom + scrollContainer.scrollLeft,
      width: tabRect.width / zoom
    };
  };
  
  /**
   * Calculates indicator position based on variant and width
   * @param tab - Target tab
   * @param indicatorWidth - Width of the indicator
   * @returns {Object} Position information
   */
  const calculatePosition = (tab: TabComponent, indicatorWidth: number, zoom: number): { left: number } => {
    const { left, width: tabWidth } = getTabPosition(tab.element, zoom);
    
    // For primary tabs with text label width, center under the label group
    if (mergedConfig.variant !== 'secondary' && 
        (mergedConfig.widthStrategy === 'auto' || mergedConfig.widthStrategy === 'content')) {
      const textElement = indicatorContent(tab);
      
      if (textElement) {
        // Get text element position relative to tab
        const textRect = textElement.getBoundingClientRect();
        const tabRect = tab.element.getBoundingClientRect();
        const textLeft = (textRect.left - tabRect.left) / zoom;
        
        // Centred under the label group: the 2dp inset on each side, or a short label's
        // 24dp minimum overhanging it evenly.
        return {
          left: left + textLeft + (textRect.width / zoom - indicatorWidth) / 2
        };
      }
    }
    
    // For secondary tabs or when no text element found
    // For centered indicators, center in the tab
    if (indicatorWidth < tabWidth) {
      return {
        left: left + ((tabWidth - indicatorWidth) / 2)
      };
    }
    
    // For full-width indicators
    return { left };
  };
  
  /**
   * Moves indicator to specified tab
   * @param tab - Target tab
   * @param immediate - Whether to skip animation
   */
  const moveToTab = (tab: TabComponent, immediate: boolean = false): void => {
    if (!tab || !tab.element) {
      console.error('Invalid tab or tab has no element');
      return;
    }

    // Store current tab for later updates
    currentTab = tab;

    if (anchor === null && element.isConnected) {
      anchor = anchorSupport(element.ownerDocument);
      setPath();
    }

    // The stylesheet anchors the indicator to the active label or tab and
    // springs `left`. A resize has already moved that anchor, so an immediate
    // update snaps instead of gliding. Nothing here is measured.
    if (anchor !== false) {
      if (anchor === true && immediate) {
        element.style.transition = 'none';
        void element.offsetHeight;
        setPath();
      }
      return;
    }
    
    // Leave an unlaid-out tab alone. Its first real position must snap, even
    // if the selection changed before the row became visible.
    if (!tab.element.offsetWidth) return;
    const zoom = effectiveZoom(tab.element);
    const width = calculateWidth(tab, zoom);
    const { left } = calculatePosition(tab, width, zoom);
    const transform = `translateX(${left}px)`;
    const size = `${width}px`;
    const style = element.style;
    // The inline target can already match while the transition is still running.
    if (style.width === size && style.transform === transform &&
        (!immediate || element.getAnimations?.().length === 0)) return;
    if (!style.transform) immediate = true;
    if (immediate) style.transition = 'none';
    style.width = size;
    style.transform = transform;
    if (immediate) {
      void element.offsetHeight;
      setPath();
    }
  };
  
  /**
   * Updates indicator position (e.g. after resize)
   */
  const update = (): void => {
    if (currentTab) {
      moveToTab(currentTab, true);
    }
  };
  
  /**
   * Shows the indicator
   */
  const show = (): void => {
    element.style.opacity = '1';
  };
  
  /**
   * Hides the indicator
   */
  const hide = (): void => {
    element.style.opacity = '0';
  };
  
  /**
   * Sets indicator color
   * @param color - CSS color value
   */
  const setColor = (color: string): void => {
    element.style.backgroundColor = color;
  };
  
  /**
   * Cleans up and destroys the indicator
   */
  const destroy = (): void => {
    if (element.parentNode) {
      element.parentNode.removeChild(element);
    }
    currentTab = null;
  };
  
  return {
    element,
    moveToTab,
    show,
    hide,
    setColor,
    update,
    destroy
  };
};

// src/core/compose/features/track.ts
/**
 * @module core/compose/features
 */

import { BaseComponent, ElementComponent } from '../component';

import { getHTMLPolicy, setHTML } from "../../dom/html";
import { isServerDocument } from "../../dom/server-document";
/**
 * Configuration for track feature
 */
export interface TrackConfig {
  /**
   * CSS class prefix
   */
  prefix: string;
  
  /**
   * Component name for class generation
   */
  componentName: string;
  
  /**
   * Custom icon HTML or 'none'
   */
  icon?: string;

  /**
   * Icon HTML shown in the unselected handle, which then grows to 24dp: M3's
   * "icon on selected and unselected switch" configuration.
   */
  unselectedIcon?: string;

  /**
   * When true, the thumb graphic is `aria-hidden`. Omitted and false leave
   * the default bytes alone: the wrapper check pins that HTML.
   */
  controlLabelOnly?: boolean;
}

/**
 * Component with track and thumb elements
 */
export interface TrackComponent extends BaseComponent {
  /**
   * Track element
   */
  track: HTMLElement;
  
  /**
   * Thumb element
   */
  thumb: HTMLElement;
}

/**
 * Default checkmark icon SVG
 * @private
 */
const DEFAULT_ICON = `
<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="20 6 9 17 4 12"></polyline>
</svg>`;

const SVG_NS = "http://www.w3.org/2000/svg";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

/** The default graphic's nodes, built once per document with DOM APIs. */
const defaultGraphics = new WeakMap<Document, Node>();

/** Complete default track subtrees per document and class key, cloned per instance. */
const defaultTracks = new WeakMap<Document, Map<string, HTMLElement>>();

/**
 * The default graphic, built with DOM APIs as the markup above parses: the
 * same nodes, attribute order and whitespace, so the serialized output is
 * unchanged. Parsing the markup per instance through the HTML sink costs
 * more than cloning these nodes.
 */
const createDefaultGraphic = (doc: Document): Node => {
  const fragment = doc.createDocumentFragment();
  const svg = doc.createElementNS(SVG_NS, "svg");
  // As the HTML parser sets it: in the XMLNS namespace
  svg.setAttributeNS(XMLNS_NS, "xmlns", SVG_NS);
  for (const [name, value] of [
    ["width", "16"],
    ["height", "16"],
    ["viewBox", "0 0 24 24"],
    ["fill", "none"],
    ["stroke", "currentColor"],
    ["stroke-width", "2"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
  ]) {
    svg.setAttribute(name, value);
  }
  const polyline = doc.createElementNS(SVG_NS, "polyline");
  polyline.setAttribute("points", "20 6 9 17 4 12");
  svg.append("\n  ", polyline, "\n");
  fragment.append("\n", svg);
  return fragment;
};

/**
 * Adds track and thumb elements to a component
 * 
 * @param config - Track configuration
 * @returns Function that enhances a component with track and thumb elements
 */
export const withTrack = <T extends TrackConfig>(config: T) => 
  <C extends ElementComponent>(component: C): C & TrackComponent => {
    // The common default track is one subtree cloned per instance: building
    // its spans and graphic with DOM calls takes several times longer.
    if (!config.icon && !config.unselectedIcon && !getHTMLPolicy() && !isServerDocument(document)) {
      const doc = document;
      let tracks = defaultTracks.get(doc);
      if (!tracks) {
        tracks = new Map();
        defaultTracks.set(doc, tracks);
      }
      const key = `${config.prefix}\u0000${config.componentName}\u0000${config.controlLabelOnly ? 1 : 0}`;
      let template = tracks.get(key);
      if (!template) {
        template = doc.createElement('span');
        template.className = `${config.prefix}-${config.componentName}__track`;
        const templateThumb = doc.createElement('span');
        templateThumb.className = `${config.prefix}-${config.componentName}__thumb`;
        const templateIcon = doc.createElement('span');
        templateIcon.className = `${config.prefix}-${config.componentName}__thumb-icon`;
        // The switch name is the label or aria-label on the input, so the thumb
        // graphic is decorative. Default HTML stays the recorded bytes. Only the
        // wrapper opt-in may add aria-hidden (https://w3c.github.io/aria/#aria-hidden).
        if (config.controlLabelOnly) templateIcon.setAttribute('aria-hidden', 'true');
        let graphic = defaultGraphics.get(doc);
        if (!graphic) {
          graphic = createDefaultGraphic(doc);
          defaultGraphics.set(doc, graphic);
        }
        templateIcon.append(graphic.cloneNode(true));
        templateThumb.appendChild(templateIcon);
        template.appendChild(templateThumb);
        tracks.set(key, template);
      }
      const track = template.cloneNode(true) as HTMLElement;
      const thumb = track.firstChild as HTMLElement;
      component.element.appendChild(track);
      return {
        ...component,
        track,
        thumb
      };
    }

    const track = document.createElement('span');
    track.className = `${config.prefix}-${config.componentName}__track`;

    const thumb = document.createElement('span');
    thumb.className = `${config.prefix}-${config.componentName}__thumb`;
    track.appendChild(thumb);

    // Add icon inside thumb if provided or use default
    if (config.icon !== 'none') {
      const icon = document.createElement('span');
      icon.className = `${config.prefix}-${config.componentName}__thumb-icon`;
      // The switch name is the label or aria-label on the input, so the thumb
      // graphic is decorative. Default HTML stays the recorded bytes. Only the
      // wrapper opt-in may add aria-hidden (https://w3c.github.io/aria/#aria-hidden).
      if (config.controlLabelOnly) icon.setAttribute('aria-hidden', 'true');
      if (config.icon) {
        setHTML(icon, config.icon);
      } else if (getHTMLPolicy() || isServerDocument(icon.ownerDocument)) {
        // A page's policy sees every markup string written into it, and the
        // server renderer's DOM (linkedom) puts a new attribute first, so
        // built nodes would serialise in reverse attribute order: both paths
        // write the markup instead.
        setHTML(icon, DEFAULT_ICON);
      } else {
        const doc = icon.ownerDocument;
        let graphic = defaultGraphics.get(doc);
        if (!graphic) {
          graphic = createDefaultGraphic(doc);
          defaultGraphics.set(doc, graphic);
        }
        icon.append(graphic.cloneNode(true));
      }
      thumb.appendChild(icon);
    }

    if (config.unselectedIcon) {
      const icon = document.createElement('span');
      icon.className = `${config.prefix}-${config.componentName}__thumb-icon ${config.prefix}-${config.componentName}__thumb-icon--unselected`;
      if (config.controlLabelOnly) icon.setAttribute('aria-hidden', 'true');
      setHTML(icon, config.unselectedIcon);
      thumb.appendChild(icon);
      component.element.classList.add(`${config.prefix}-${config.componentName}--icons`);
    }

    component.element.appendChild(track);

    return {
      ...component,
      track,
      thumb
    };
  };
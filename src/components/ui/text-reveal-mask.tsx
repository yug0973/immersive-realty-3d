/**
 * Masked text reveal. Adapted from "Text Reveal (Mask)" by soralabs on 21st.dev:
 * words are measured into lines, then each line (or word, or letter) slides up out of a mask.
 */
import { motion, type UseInViewOptions, useInView, useReducedMotion } from 'motion/react';
import React, { type ElementType, isValidElement, type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';

type SplitBy = 'lines' | 'words' | 'chars';

const SPLIT_DEFAULTS: Record<SplitBy, { duration: number; stagger: number }> = {
  lines: { duration: 0.9, stagger: 0.09 },
  words: { duration: 0.7, stagger: 0.06 },
  chars: { duration: 0.5, stagger: 0.018 },
};

const EXPO_OUT = [0.19, 1, 0.22, 1] as const;
const WHITESPACE_RE = /\s+/;

interface WordToken {
  emphasized: boolean;
  text: string;
}

interface LineCharUnit {
  char: string;
  staggerIndex: number;
}

export interface MaskedTextRevealProps {
  as?: keyof React.JSX.IntrinsicElements;
  children?: ReactNode;
  className?: string;
  delay?: number;
  duration?: number;
  once?: boolean;
  splitBy?: SplitBy;
  stagger?: number;
  text?: string;
  viewportMargin?: UseInViewOptions['margin'];
  yPercent?: number;
}

function collectWords(node: ReactNode, emphasized = false): WordToken[] {
  if (typeof node === 'string') {
    return node
      .split(WHITESPACE_RE)
      .filter(Boolean)
      .map((text) => ({ text, emphasized }));
  }
  if (Array.isArray(node)) return node.flatMap((child) => collectWords(child, emphasized));
  if (isValidElement(node)) {
    const next = emphasized || node.type === 'strong' || node.type === 'b';
    return collectWords((node.props as { children?: ReactNode }).children, next);
  }
  return [];
}

type LineGroup = number[];

function groupWordsByLine(measureNode: HTMLDivElement): LineGroup[] {
  const measureWords = measureNode.querySelectorAll('[data-measure-word]');
  if (measureWords.length === 0) return [[0]];
  const groups: LineGroup[] = [];
  let current: LineGroup = [];
  let lastTop = -1;
  measureWords.forEach((node, index) => {
    const top = (node as HTMLElement).offsetTop;
    if (lastTop !== -1 && top > lastTop + 1) {
      groups.push(current);
      current = [];
    }
    current.push(index);
    lastTop = top;
  });
  if (current.length > 0) groups.push(current);
  return groups.length > 0 ? groups : [[0]];
}

function resolveContainerWidth(container: HTMLElement): number {
  if (container.clientWidth > 0) return container.clientWidth;
  const parent = container.parentElement;
  return parent && parent.clientWidth > 0 ? parent.clientWidth : 0;
}

function useLineGroups(words: WordToken[], className: string | undefined, containerRef: RefObject<HTMLDivElement | null>) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [lineGroups, setLineGroups] = useState<LineGroup[] | null>(null);
  const key = `${className ?? ''}:${words.map((w) => w.text).join('\u0000')}`;

  useLayoutEffect(() => {
    const container = containerRef.current;
    const measureNode = measureRef.current;
    if (!(container && measureNode)) return undefined;
    let cancelled = false;
    const measure = () => {
      if (cancelled) return;
      const width = resolveContainerWidth(container);
      if (width > 0) measureNode.style.width = `${width}px`;
      setLineGroups(groupWordsByLine(measureNode));
    };
    measure();
    void document.fonts.ready.then(measure);
    const sizes = new ResizeObserver(measure);
    sizes.observe(container);
    return () => {
      cancelled = true;
      sizes.disconnect();
    };
  }, [containerRef, key]);

  const measureLayer = (
    <div aria-hidden className={cn('reveal-measure', className)} ref={measureRef}>
      {words.map((word, index) => (
        <span className="reveal-word" style={index < words.length - 1 ? { marginInlineEnd: '0.25em' } : undefined} data-measure-word key={index}>
          {word.text}
        </span>
      ))}
    </div>
  );
  return { lineGroups, measureLayer };
}

const Line: React.FC<{ children: ReactNode }> = ({ children }) => <span className="reveal-line">{children}</span>;

const Target: React.FC<{ animate: boolean; children: ReactNode; className?: string; delay: number; block?: boolean; duration: number; yPercent: number }> = ({
  animate,
  children,
  className,
  delay,
  block,
  duration,
  yPercent,
}) => {
  const hidden = `${yPercent}%`;
  return (
    <motion.span
      animate={animate ? { y: '0%' } : { y: hidden }}
      className={cn(block ? 'reveal-block' : 'reveal-inline', className)}
      initial={{ y: hidden }}
      transition={{ duration, delay, ease: EXPO_OUT }}
    >
      {children}
    </motion.span>
  );
};

export function MaskedTextReveal({
  text,
  children,
  as: Tag = 'p',
  splitBy = 'lines',
  duration,
  stagger,
  yPercent = 110,
  delay = 0,
  once = true,
  viewportMargin = '0px 0px -18% 0px',
  className,
}: MaskedTextRevealProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const inView = useInView(rootRef, { once, margin: viewportMargin });
  const content = text ?? children;
  const words = useMemo(() => collectWords(content), [content]);
  const label = useMemo(() => words.map((w) => w.text).join(' '), [words]);
  const defaults = SPLIT_DEFAULTS[splitBy];
  const dur = duration ?? defaults.duration;
  const step = stagger ?? defaults.stagger;
  const { lineGroups, measureLayer } = useLineGroups(words, className, rootRef);

  const order = useMemo(() => {
    const map = new Map<number, number>();
    let i = 0;
    for (const group of lineGroups ?? []) for (const w of group) map.set(w, i++);
    return map;
  }, [lineGroups]);

  const charLines = useMemo(() => {
    let n = 0;
    return (lineGroups ?? []).map((group) => {
      const chars: LineCharUnit[] = [];
      group.forEach((wordIndex, index) => {
        const word = words[wordIndex];
        if (!word) return;
        for (const char of word.text) chars.push({ char, staggerIndex: n++ });
        if (index < group.length - 1) chars.push({ char: ' ', staggerIndex: n++ });
      });
      return chars;
    });
  }, [lineGroups, words]);

  const Component = Tag as ElementType;
  const ready = lineGroups !== null && lineGroups.length > 0;
  if (reduced || words.length === 0) {
    return (
      <div className="reveal-root" ref={rootRef}>
        <Component className={className}>{content}</Component>
      </div>
    );
  }
  const go = inView && ready;
  const gap = (i: number) => (i < words.length - 1 ? { marginInlineEnd: '0.25em' } : undefined);

  let body: ReactNode = null;
  if (ready && splitBy === 'lines') {
    body = lineGroups.map((group, li) => (
      <Line key={li}>
        <Target animate={go} block delay={delay + li * step} duration={dur} yPercent={yPercent}>
          {group.map((wi) => (
            <span key={wi} className="reveal-word" style={gap(wi)}>
              {words[wi]?.text}
            </span>
          ))}
        </Target>
      </Line>
    ));
  } else if (ready && splitBy === 'words') {
    body = lineGroups.map((group, li) => (
      <Line key={li}>
        {group.map((wi) => (
          <span key={wi} style={gap(wi)} className="reveal-word">
            <Target animate={go} delay={delay + (order.get(wi) ?? 0) * step} duration={dur} yPercent={yPercent}>
              {words[wi]?.text}
            </Target>
          </span>
        ))}
      </Line>
    ));
  } else if (ready) {
    body = charLines.map((group, li) => (
      <Line key={li}>
        {group.map((t, ci) => (
          <Target key={ci} animate={go} delay={delay + t.staggerIndex * step} duration={dur} yPercent={yPercent}>
            {t.char === ' ' ? ' ' : t.char}
          </Target>
        ))}
      </Line>
    ));
  }

  return (
    <div className="reveal-root" ref={rootRef}>
      {measureLayer}
      <Component aria-label={label} className={cn(className, !ready && 'reveal-wait')}>
        {body}
      </Component>
    </div>
  );
}

export default MaskedTextReveal;

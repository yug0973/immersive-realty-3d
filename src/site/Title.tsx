import React from 'react';

/** Splits a line into letters so they can rise in one after another, like an anime title card. */
export const Title: React.FC<{ text: string; as?: 'h1' | 'h2'; className?: string }> = ({ text, as: Tag = 'h2', className }) => {
  let i = 0;
  return (
    <Tag className={`title ${className ?? ''}`} aria-label={text}>
      {text.split(' ').map((word, w) => (
        <span key={w} className="title-word" aria-hidden="true">
          {[...word].map((ch) => (
            <span key={i} className="title-ch" style={{ '--i': i++ } as React.CSSProperties}>
              {ch}
            </span>
          ))}
        </span>
      ))}
    </Tag>
  );
};

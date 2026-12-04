import React, { forwardRef, useEffect, useState } from 'react';
import { photo } from './content';

interface Props {
  name: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  eager?: boolean;
}

const EXTENSIONS = ['webp', 'png', 'jpg'] as const;

/** Shows public/photos/<name>.png or .jpg, or a quiet panel naming the illustration still to be added. */
export const Photo = forwardRef<HTMLDivElement, Props>(({ name, alt, className, style, eager }, ref) => {
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [name]);
  const missing = attempt >= EXTENSIONS.length;
  return (
    <div ref={ref} className={`photo ${className ?? ''}`} style={style}>
      {missing ? (
        <p>
          Illustration to add: <b>{name}.png</b>
        </p>
      ) : (
        <img src={photo(name, EXTENSIONS[attempt])} alt={alt} loading={eager ? 'eager' : 'lazy'} onError={() => setAttempt((a) => a + 1)} />
      )}
    </div>
  );
});
Photo.displayName = 'Photo';

import React from 'react';

/** Label that rolls up to a fresh copy of itself on hover, a small detail most award-winning sites share. */
export const Roll: React.FC<{ children: string }> = ({ children }) => (
  <span className="roll" data-text={children}>
    <span>{children}</span>
  </span>
);

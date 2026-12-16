'use client';

import React, { createContext, useContext, useState, type ReactNode } from 'react';

interface CollapsibleContextType {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CollapsibleContext = createContext<CollapsibleContextType | null>(null);

function useCollapsibleContext() {
  const context = useContext(CollapsibleContext);
  if (!context) {
    throw new Error('Collapsible components must be used within Collapsible');
  }
  return context;
}

interface CollapsibleProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}

export function Collapsible({ open, onOpenChange, children, className = '' }: CollapsibleProps) {
  return (
    <CollapsibleContext.Provider value={{ open, onOpenChange }}>
      <div className={className}>{children}</div>
    </CollapsibleContext.Provider>
  );
}

interface CollapsibleTriggerProps {
  children: ReactNode;
  className?: string;
}

export function CollapsibleTrigger({ children, className = '' }: CollapsibleTriggerProps) {
  const { open, onOpenChange } = useCollapsibleContext();
  return (
    <button
      type="button"
      className={className}
      onClick={() => onOpenChange(!open)}
      aria-expanded={open}
    >
      {children}
    </button>
  );
}

interface CollapsibleContentProps {
  children: ReactNode;
  className?: string;
}

export function CollapsibleContent({ children, className = '' }: CollapsibleContentProps) {
  const { open } = useCollapsibleContext();
  if (!open) return null;
  return <div className={className}>{children}</div>;
}
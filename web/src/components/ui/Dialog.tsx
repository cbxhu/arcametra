'use client';

import React, { createContext, useContext, useState, type ReactNode, type HTMLAttributes } from 'react';

interface DialogContextType {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const DialogContext = createContext<DialogContextType | null>(null);

function useDialogContext() {
  const context = useContext(DialogContext);
  if (!context) {
    throw new Error('Dialog components must be used within Dialog');
  }
  return context;
}

interface DialogProps {
  children: ReactNode;
}

export function Dialog({ children }: DialogProps) {
  const [open, setOpen] = useState(false);

  return (
    <DialogContext.Provider value={{ open, onOpenChange: setOpen }}>
      {children}
    </DialogContext.Provider>
  );
}

interface DialogTriggerProps extends HTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
  children: ReactNode;
}

export function DialogTrigger({ asChild = false, children, ...props }: DialogTriggerProps) {
  const { onOpenChange } = useDialogContext();
  const handleClick = () => onOpenChange(true);

  if (asChild) {
    return React.isValidElement(children)
      ? React.cloneElement(children as React.ReactElement<any>, { onClick: handleClick, ...props })
      : children;
  }
  return <button type="button" onClick={handleClick} {...props}>{children}</button>;
}

interface DialogContentProps {
  children: ReactNode;
  className?: string;
  onClose?: () => void;
}

export function DialogContent({ children, className = '', onClose }: DialogContentProps) {
  const { open, onOpenChange } = useDialogContext();

  if (!open) return null;

  const handleClose = () => {
    onOpenChange(false);
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={handleClose}>
      <div
        className={`w-full max-w-lg rounded-lg bg-dark-surface-container border border-dark-outline-variant ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

interface DialogHeaderProps {
  children: ReactNode;
  className?: string;
}

export function DialogHeader({ children, className = '' }: DialogHeaderProps) {
  return <div className={`p-6 ${className}`}>{children}</div>;
}

interface DialogTitleProps {
  children: ReactNode;
  className?: string;
}

export function DialogTitle({ children, className = '' }: DialogTitleProps) {
  return <h2 className={`font-headline text-title-md text-dark-on-surface ${className}`}>{children}</h2>;
}

interface DialogDescriptionProps {
  children: ReactNode;
  className?: string;
}

export function DialogDescription({ children, className = '' }: DialogDescriptionProps) {
  return <p className={`font-body text-body-sm text-dark-on-surface-variant mt-1 ${className}`}>{children}</p>;
}

interface DialogFooterProps {
  children: ReactNode;
  className?: string;
}

export function DialogFooter({ children, className = '' }: DialogFooterProps) {
  return <div className={`flex justify-end gap-2 p-6 border-t border-dark-outline-variant ${className}`}>{children}</div>;
}
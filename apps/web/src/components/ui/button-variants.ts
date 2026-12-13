import { cva, type VariantProps } from 'class-variance-authority';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-extrabold whitespace-nowrap transition-[transform,box-shadow] disabled:pointer-events-none disabled:bg-[#2a3540] disabled:text-muted-foreground disabled:shadow-[0_4px_0_#1c232a] [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'bg-primary text-primary-foreground shadow-[0_4px_0_var(--primary-shadow)] active:translate-y-0.5 active:shadow-[0_2px_0_var(--primary-shadow)]',
        outline:
          'border-2 border-border-strong bg-transparent text-foreground shadow-[0_4px_0_var(--border-strong)] active:translate-y-0.5 active:shadow-[0_2px_0_var(--border-strong)]',
        ghost: 'bg-transparent text-sidebar-foreground hover:bg-secondary',
        link: 'text-info underline underline-offset-4 hover:text-[#b8d8ff]',
      },
      size: {
        default: 'h-[52px] px-6 text-base',
        sm: 'h-11 px-4 text-[15px]',
        icon: 'size-11',
      },
    },
    // A link lines up with the text around it: the sizes keep their height, not their padding.
    compoundVariants: [{ variant: 'link', className: 'px-0' }],
    defaultVariants: { variant: 'primary', size: 'default' },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonVariants>;

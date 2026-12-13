export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="flex size-[34px] items-center justify-center rounded-[10px] bg-primary text-[19px] font-extrabold text-primary-foreground shadow-[0_3px_0_var(--primary-shadow)]"
      >
        D
      </span>
      <span className="text-xl font-extrabold">DamdiPedia</span>
    </div>
  );
}

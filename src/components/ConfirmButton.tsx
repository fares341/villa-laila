'use client';
/**
 * A submit button that asks first. Its own name/value (e.g. decision=verify) is also written into a hidden field of
 * the form before it is sent, because a form sent to a server action after a confirm box can lose which button was pressed.
 */
export function ConfirmButton({ message, children, className = '', name, value }: { message: string; children: React.ReactNode; className?: string; name?: string; value?: string }) {
  return (
    <button type="submit" name={name} value={value} className={className}
      onClick={(e) => {
        if (!window.confirm(message)) { e.preventDefault(); return; }
        const form = e.currentTarget.form;
        if (form && name) {
          let h = form.querySelector<HTMLInputElement>(`input[type=hidden][data-confirm="${name}"]`);
          if (!h) { h = document.createElement('input'); h.type = 'hidden'; h.name = name; h.dataset.confirm = name; form.prepend(h); }
          h.value = value ?? '';
        }
      }}>{children}</button>
  );
}

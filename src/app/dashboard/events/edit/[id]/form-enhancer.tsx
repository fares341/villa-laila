'use client';

import { useEffect, useState } from 'react';

export function EventFormEnhancer({ eventId, isNew }: { eventId: string; isNew: boolean }) {
  const [restored, setRestored] = useState(false);
  const [validationErr, setValidationErr] = useState<string | null>(null);

  useEffect(() => {
    const storageKey = `vl_event_draft_${eventId}`;
    const form = document.querySelector('form[action*="eventSave"], form:has(input[name="titleEn"])') as HTMLFormElement | null;
    if (!form) return;

    // 1. Restore draft if available
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const data = JSON.parse(saved);
        let restoredCount = 0;
        for (const [name, val] of Object.entries(data)) {
          if (!name || val == null || val === '') continue;
          const element = form.elements.namedItem(name);
          if (!element) continue;

          if (element instanceof RadioNodeList) {
            element.value = String(val);
            restoredCount++;
          } else if (element instanceof HTMLInputElement) {
            if (element.type === 'checkbox') {
              element.checked = Boolean(val);
            } else if (element.type === 'radio') {
              element.checked = element.value === String(val);
            } else if (element.type !== 'file' && element.type !== 'hidden') {
              if (!element.value || isNew) {
                element.value = String(val);
                restoredCount++;
              }
            }
          } else if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
            if (!element.value || isNew) {
              element.value = String(val);
              restoredCount++;
            }
          }
        }
        if (restoredCount > 0) {
          setRestored(true);
        }
      }
    } catch (e) {
      console.warn('Failed to restore draft', e);
    }

    // 2. Dynamic Recurrence visibility
    const recSelect = form.querySelector('select[name="recurrence"]') as HTMLSelectElement | null;
    const onceContainer = document.getElementById('date-once-container');
    const weekdaysContainer = document.getElementById('date-weekdays-container');
    const onceDateInput = form.querySelector('input[name="onceDate"]') as HTMLInputElement | null;

    const updateRecurrenceUI = () => {
      const mode = recSelect?.value || 'once';
      if (onceContainer) {
        onceContainer.style.display = mode === 'once' ? 'block' : 'none';
      }
      if (weekdaysContainer) {
        weekdaysContainer.style.display = mode === 'weekly' ? 'block' : 'none';
      }
      if (onceDateInput) {
        if (mode === 'once') {
          onceDateInput.required = true;
        } else {
          onceDateInput.required = false;
        }
      }
    };
    updateRecurrenceUI();
    recSelect?.addEventListener('change', updateRecurrenceUI);

    // 3. Auto-save on any input change
    const handleInput = () => {
      try {
        const formData = new FormData(form);
        const obj: Record<string, any> = {};
        formData.forEach((value, key) => {
          if (key === 'image') return; // ignore files
          if (obj[key] !== undefined) {
            if (!Array.isArray(obj[key])) obj[key] = [obj[key]];
            obj[key].push(value);
          } else {
            obj[key] = value;
          }
        });
        sessionStorage.setItem(storageKey, JSON.stringify(obj));
      } catch (e) {
        // quota exceeded
      }
    };

    form.addEventListener('input', handleInput);
    form.addEventListener('change', handleInput);

    // 4. Pre-submit validation
    const handleSubmit = (e: SubmitEvent) => {
      setValidationErr(null);

      // Check title
      const titleInput = form.querySelector('input[name="titleEn"]') as HTMLInputElement | null;
      if (titleInput && !titleInput.value.trim()) {
        e.preventDefault();
        setValidationErr('⚠️ يرجى كتابة اسم الفعالية بالإنجليزية / Please enter English title');
        titleInput.focus();
        titleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      // Check recurrence
      const rec = recSelect?.value || 'once';
      if (rec === 'once') {
        if (onceDateInput && !onceDateInput.value.trim()) {
          e.preventDefault();
          setValidationErr('⚠️ يرجى اختيار تاريخ الفعالية / Please pick the event date');
          onceDateInput.focus();
          onceDateInput.classList.add('border-red-500', 'ring-2', 'ring-red-300');
          onceDateInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      } else if (rec === 'weekly') {
        const checked = form.querySelectorAll('input[name="weekdays"]:checked');
        if (checked.length === 0) {
          e.preventDefault();
          setValidationErr('⚠️ يرجى اختيار يوم واحد على الأقل من أيام الأسبوع / Please pick at least one weekday');
          weekdaysContainer?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }

      // Check start & end time
      const startTime = form.querySelector('input[name="startTime"]') as HTMLInputElement | null;
      const endTime = form.querySelector('input[name="endTime"]') as HTMLInputElement | null;
      if (startTime && endTime) {
        if (!startTime.value || !endTime.value) {
          e.preventDefault();
          setValidationErr('⚠️ يرجى تحديد وقت البداية والنهاية / Please set start and end time');
          startTime.focus();
          return;
        }
        if (startTime.value === endTime.value) {
          e.preventDefault();
          setValidationErr('⚠️ وقت البداية ووقت النهاية لا يمكن أن يكونا متطابقين / Start and end time must be different');
          endTime.focus();
          return;
        }
      }
    };

    form.addEventListener('submit', handleSubmit);

    return () => {
      recSelect?.removeEventListener('change', updateRecurrenceUI);
      form.removeEventListener('input', handleInput);
      form.removeEventListener('change', handleInput);
      form.removeEventListener('submit', handleSubmit);
    };
  }, [eventId, isNew]);

  const clearDraft = () => {
    const storageKey = `vl_event_draft_${eventId}`;
    sessionStorage.removeItem(storageKey);
    setRestored(false);
    window.location.reload();
  };

  return (
    <>
      {validationErr && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-2xl bg-red-600 px-6 py-4 text-white shadow-2xl transition-all">
          <span className="text-2xl">⚠️</span>
          <div>
            <p className="text-sm font-bold">{validationErr}</p>
            <p className="text-xs text-red-100">تم منع الإرسال حتى لا تفقد البيانات التي كتبتها.</p>
          </div>
          <button type="button" onClick={() => setValidationErr(null)} className="ms-3 rounded-full bg-white/20 p-1 hover:bg-white/30 text-xs">✕</button>
        </div>
      )}
      {restored && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-lg">💾</span>
            <span>
              <b>تم استرجاع مسودتك المكتوبة تلقائياً</b> حتى لا تضيع منك أي معلومات كتبتها.
            </span>
          </div>
          <button
            type="button"
            onClick={clearDraft}
            className="rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            مسح المسودة (Clear)
          </button>
        </div>
      )}
    </>
  );
}

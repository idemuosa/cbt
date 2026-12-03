# Examination security considerations

This is a research checklist for Kesia College of Nursing, not a claim that these controls are implemented or that a browser is a secure lockdown environment.

- Fullscreen, visibility and focus events may support invigilation, but can be bypassed and cannot control other devices. Evaluate accessibility and false positives before acting on them.
- Question and option randomization may reduce casual copying, but is not a substitute for keeping answer keys server-side. Check the actual implementation before assuming randomization is enabled.
- Webcam or IP monitoring would require separate design, privacy safeguards, consent and implementation; neither is promised here.
- Disabling selection, context menus or shortcuts does not prevent extraction of content visible in the browser.
- The backend controls exam deadlines and result release, and saves drafts during an attempt. After the deadline, only the last server-saved draft is graded; unsaved local changes are not accepted.
- Matric-number-only login allows anyone who knows the number to impersonate the student. Use stronger identity verification for high-stakes exams.

See [security_spec.md](security_spec.md) for a threat-oriented review checklist and [README.md](README.md) for deployment safeguards.

# Kesia College of Nursing CBT security review checklist

This checklist describes desired properties and attack scenarios, not a certification or a complete test suite. The deployed Firestore rules deny direct client access; the trusted backend uses the Admin SDK and must validate and authorize every request itself.

## Review targets

- Only a trusted operator may provision `users/{google uid}` with the admin role. Students must not be able to create admins, manage exams or list all users.
- Candidate login currently requires only an active matric number; it does **not** establish the person's identity. Knowledge of the number permits impersonation.
- Exam delivery must not disclose answer keys or rubrics; submitted scores and result release must be controlled by the server. Results should be visible only to the owning candidate after release.
- The server sets deadlines and saves answer drafts. After expiry, only the last server-saved draft is graded; unsaved local changes are discarded. Students need a reliable connection and should monitor save status.
- Legacy client-written attempts are untrusted and are not automatically migrated to `cbt_attempts`. Review historical candidates and results before any trusted migration.

## Abuse cases to test

Test profile/role spoofing, unauthorized exam creation, answer-key leakage, score injection, time tampering, changes after submission, nonexistent exams, oversized question payloads, invalid document IDs, unauthorized user lists and concurrent attempts. Test against both API authorization and the actually deployed default-deny rules; never assume rules constrain Admin SDK operations. Review changes and repeat tests before deployment.

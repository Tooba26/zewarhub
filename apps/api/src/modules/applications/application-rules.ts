import {
  APPLICATION_FIELD_KEYS,
  REQUIRED_DOCUMENT_KINDS,
  REQUIRED_FIELDS,
  type ApplicationDocument,
  type ApplicationIssue,
  type ApplicationValues,
} from '@zewarhub/contracts';

/** CNIC and NTN are compared and stored as digits only. */
export const digitsOnly = (value: string) => value.replace(/\D/g, '');

export const EMPTY_VALUES: ApplicationValues = Object.fromEntries(
  APPLICATION_FIELD_KEYS.map((key) => [key, null]),
) as ApplicationValues;

/**
 * Everything that still blocks a submission, in the order the form asks for it. An empty list
 * means the application can be submitted.
 */
export function applicationIssues(input: {
  values: ApplicationValues;
  hasCnic: boolean;
  phoneVerified: boolean;
  documents: Pick<ApplicationDocument, 'kind' | 'status'>[];
}): ApplicationIssue[] {
  const issues: ApplicationIssue[] = [];
  for (const key of REQUIRED_FIELDS) {
    const value = input.values[key];
    if (value === null || (Array.isArray(value) && value.length === 0)) issues.push(key);
  }
  if (!input.hasCnic) issues.push('cnic');
  for (const kind of REQUIRED_DOCUMENT_KINDS) {
    if (!input.documents.some((doc) => doc.kind === kind)) issues.push(`documents.${kind}`);
  }
  // Only checked files can be submitted. A file still being checked holds the submission back.
  if (input.documents.some((doc) => doc.status !== 'CLEAN')) issues.push('documentsChecking');
  if (!input.phoneVerified) issues.push('phoneVerified');
  return issues;
}

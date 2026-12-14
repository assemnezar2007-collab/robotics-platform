export const validationEn = {
  required: 'This field is required.',
  invalidEmail: 'Please enter a valid email address.',
  passwordMinLength: 'Password must be at least {{min}} characters long.',
  passwordMaxLength: 'Password must not exceed {{max}} characters.',
  passwordComplexity: 'Password must include uppercase, lowercase, a number, and a special character.',
  passwordMismatch: 'Passwords do not match.',
  invalidPhone: 'Please enter a valid phone number.',
  minLength: 'Must be at least {{min}} characters.',
  maxLength: 'Must not exceed {{max}} characters.',
  invalidLanguage: 'Please select a supported language.',
  invalidToken: 'Verification token is invalid.',
} as const;

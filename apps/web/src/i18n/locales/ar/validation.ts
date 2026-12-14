export const validationAr = {
  required: 'هذا الحقل مطلوب.',
  invalidEmail: 'يرجى إدخال بريد إلكتروني صحيح.',
  passwordMinLength: 'يجب ألا تقل كلمة المرور عن {{min}} أحرف.',
  passwordMaxLength: 'يجب ألا تتجاوز كلمة المرور {{max}} حرفاً.',
  passwordComplexity: 'يجب أن تحتوي كلمة المرور على حرف كبير وحرف صغير ورقم ورمز خاص على الأقل.',
  passwordMismatch: 'كلمتا المرور غير متطابقتين.',
  invalidPhone: 'يرجى إدخال رقم هاتف صحيح.',
  minLength: 'يجب إدخال {{min}} أحرف على الأقل.',
  maxLength: 'يجب ألا يتجاوز النص {{max}} حرفاً.',
  invalidLanguage: 'يرجى اختيار لغة مدعومة.',
  invalidToken: 'رمز التحقق غير صالح.',
} as const;

export const passwordMin: 8;
export const passwordMax: 128;
export type PasswordStrength = 'PASSWORD_TOO_LONG' | 'PASSWORD_TOO_SHORT' | 'WEAK_PASSWORD' | 'acceptable' | 'strong';
export function passwordStrength(
    estimator: {check(password: string, inputs: string[]): {guesses: number; score: number}},
    password: string, ...accountNames: string[]
): PasswordStrength;

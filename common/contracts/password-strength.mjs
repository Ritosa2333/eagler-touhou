// Both the account API and the on-device meter use the same estimator and site vocabulary.
export const passwordMin = 8;
export const passwordMax = 128;
const commonPhrases = new Set(['correcthorsebatterystaple', 'touhouproject', 'touhouonline']);

export function passwordStrength(estimator, password, ...accountNames) {
    if (password.length > passwordMax) return 'PASSWORD_TOO_LONG';
    if ([...password].length < passwordMin) return 'PASSWORD_TOO_SHORT';
    const normalized = password.normalize('NFKC');
    const compact = normalized.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (commonPhrases.has(compact)) return 'WEAK_PASSWORD';
    const inputs = ['touhou', ...accountNames.filter(name => name.length > 0 && name.length <= 254)];
    const {guesses, score} = estimator.check(normalized.length <= passwordMax ? normalized : password, inputs);
    // Some random 8-character passwords meet the service threshold but still score 2.
    if (guesses < 100_000_000) return 'WEAK_PASSWORD';
    return score === 4 ? 'strong' : 'acceptable';
}

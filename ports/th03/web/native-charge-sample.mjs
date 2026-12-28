// Shared by the solo replay reader and room input validation.
export function validChargeSample(value) {
  return Array.isArray(value) && value.length === 4 &&
    value.every(Number.isSafeInteger) &&
    value[0] >= 0 && value[0] <= 4080 &&
    value[1] >= 0 && value[1] <= 255 &&
    value[2] >= -1 && value[2] <= 4080 &&
    value[3] >= 0 && value[3] <= 7 &&
    ((value[3] & 1) !== 0) === (value[2] >= 0) &&
    ((value[3] & 4) !== 0 || (value[0] === 0 && value[1] === 0 && value[2] === -1 && value[3] === 0));
}

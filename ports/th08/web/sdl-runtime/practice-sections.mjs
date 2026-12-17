export function validSection(core, stage, id) {
  return Number.isInteger(stage) && stage >= 0 && stage < 10 &&
    Number.isInteger(id) && id >= 0 && id < 20000 && !!core.practice_section_valid(stage, id);
}

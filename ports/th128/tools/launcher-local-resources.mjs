/** Launcher supplies the installed game package. No standalone deployment is configured. */
export function readOnlineDeployment() {
  return null;
}

export function loadOnlineResources() {
  throw new Error('The Launcher runtime requires an installed TH128 package');
}

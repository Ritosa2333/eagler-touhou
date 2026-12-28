export function isolateGitFixture() {
  const inherited = {};
  for (const key of Object.keys(process.env)) {
    if (!/^GIT_/i.test(key)) continue;
    inherited[key] = process.env[key];
    delete process.env[key];
  }
  process.env.GIT_CONFIG_GLOBAL = '/dev/null';
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  return () => {
    delete process.env.GIT_CONFIG_GLOBAL;
    delete process.env.GIT_CONFIG_NOSYSTEM;
    Object.assign(process.env, inherited);
  };
}

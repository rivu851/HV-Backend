const builds = new WeakMap();

export function ensureIndexes(model) {
  if (!builds.has(model)) {
    const build = model
      .init()
      .then(() => model.createIndexes())
      .catch((error) => {
        builds.delete(model);
        throw error;
      });
    builds.set(model, build);
  }
  return builds.get(model);
}

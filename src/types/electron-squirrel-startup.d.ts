// Ambient declaration for an untyped CommonJS package.
//
// This file deliberately has no top-level import/export: that keeps it a global
// script rather than a module, so `declare module` below declares the module
// instead of trying to augment one that has no types to augment.
declare module "electron-squirrel-startup" {
  // `module.exports` is the boolean result of the package's Squirrel
  // startup-event handler. It is imported rather than `require`d so the bundler
  // inlines it: the packaged app ships no node_modules to resolve it at runtime.
  const squirrelStartup: boolean;
  export default squirrelStartup;
}

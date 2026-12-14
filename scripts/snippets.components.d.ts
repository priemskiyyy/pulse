// The single-file components the skills import from their TypeScript fences.
// A script with no imports, so each block declares a module.
declare module "*.vue" {
  import type { DefineComponent } from "vue";

  const component: DefineComponent;
  export default component;
}

declare module "*.svelte" {
  import type { Component } from "svelte";

  const component: Component;
  export default component;
}

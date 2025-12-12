import { defineConfig } from "tsup";

export default defineConfig({
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  minify: false,
  target: "es2019",
  treeshake: true,
});

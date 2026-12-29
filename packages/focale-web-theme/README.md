# Focale Web Theme

The MIT-licensed Sass sources live in
[`focale-editor/website`](https://github.com/focale-editor/website/tree/main/packages/focale-web-theme).
Use this directory directly from a checkout. There is no npm release.

For standalone CSS, run Dart Sass at the repository root.

```sh
sass --no-source-map packages/focale-web-theme/theme.scss theme.css
```

For a Sass application, load `root` for CSS properties and `tokens` for
Sass values. Use `@use 'logo'` with `@include logo.mark` to scope the logo
styles to a component. Provide the plate, aperture and letter dimensions as
CSS custom properties. See [FocaleLogo.vue](../../app/components/ui/FocaleLogo.vue)
for the corresponding markup.

The MIT license covers the styles. Hosts supply their own artwork and fonts.

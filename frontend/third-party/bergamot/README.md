# Bergamot translator 0.6.0

The translation engine from Firefox, by the [Bergamot project](https://browser.mt) and Mozilla, under the
[Mozilla Public License 2.0](LICENSE). Neither file has been changed.

- `bergamot-translator.js` comes from Firefox's source, `toolkit/components/translations/bergamot-translator/`.
- `bergamot-translator.wasm.gz` is the matching WebAssembly file that Firefox downloads, compressed with gzip.
  The SHA-256 of the uncompressed file is `a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc`.
  Its source is at <https://github.com/mozilla/translations> (`inference/`).

`scripts/copy-assets.mjs` makes a module out of them. The language models have the same license and come from
Mozilla too; `scripts/translation-models.json` lists where each one is from.

# Browser and prompt checks

Run from the repository root. The web tests use an isolated Chrome profile. The prompt checks require the dependencies listed in `prompt-lab/requirements.txt`.

```sh
python3 web/tools/run_tests.py
python3 web/tools/build_data.py
git diff --exit-code web/js/data.js
(cd prompt-lab && python3 -m pytest -q)
```

In the [lecture exercise](../WORKSHOP.md), check both answers for each claim. The correct sequence is unsupported, supported, unsupported. Verify keyboard navigation, score reset and the manual copy fallback.

Use the [device checklist](../DEVICE_TESTS.md) for hardware-dependent features.

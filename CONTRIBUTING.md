# Contributing

1. Open an issue describing the bug or proposed change before large changes.
2. Keep AbleSci requests inside the adapter in `addon/content/tasks.js` and never log cookies, CSRF values, signed URLs, or download tokens.
3. Run the local checks before opening a pull request:

   ```sh
   node scripts/test-tasks.cjs
   python3 scripts/build.py --github-repo OWNER/REPOSITORY
   ```

4. Include reproduction steps and Zotero version. Use synthetic DOI and response data in tests; do not include private account or library data.

The website integration is based on implementation details that can change without notice. Please avoid adding behavior that bypasses authentication, access checks, or user confirmation for potentially paid downloads.

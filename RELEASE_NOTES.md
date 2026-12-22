Sinth IDE 0.5.0 takes you from the first start to a running website, and fixes the bugs on the way.

**New**

- Setup at the first start: it checks for Node.js and Sinth and helps you install what is missing. Node.js installs with one click on Windows; macOS and Linux get the download link.
- New project suggests a place, tells you what is wrong with a name, then opens the project with its first page.
- One [download page](https://sinth.yannosay.com/download) for every system.
- Settings have their own window with sections and plain names.
- Clearer controls: "Build and deploy" and "Preview" are labelled, the status bar says "No problems" or "2 errors", and every action says what it does.
- The file list works with the keyboard: arrows, Enter, F2 and Delete.

**Fixed**

- Creating a project did not open it on Windows.
- Finished tasks such as Build kept counting as running on Windows. Tabs now show whether a task finished or failed.
- With the minimap on, lines of code were drawn over it in large letters.
- Opening another folder kept the files and the running server of the old one.
- A closed folder came back at the next start.
- npm commands failed on new Windows installs that block scripts.
- Terminal windows flashed up when the IDE started.

Changed start values, such as `var num count = 5`, show up in the preview after saving with Sinth 5.9 or newer.

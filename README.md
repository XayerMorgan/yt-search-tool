# YouTube Advanced Search Tool

A privacy-focused, locally hosted YouTube search utility that allows you to perform advanced boolean queries, manage search results, and build curated URL lists without ever sending your API keys to an external server.

## Features
- **Advanced Query Builder**: Construct complex search strings using AND, OR, XOR, and Negative terms.
- **Dual API Support**: Search using either [SerpAPI](https://serpapi.com/) or [Apify](https://apify.com/).
- **Privacy First**: All API keys are AES-256-GCM encrypted and stored exclusively in your browser's local storage.
- **Date Constraints**: Filter results by exact upload date ranges.
- **List Management**: Curate, save, and export text lists of YouTube URLs.

---

## Setup & Running the Application

Because modern browsers block cross-origin (CORS) requests when running HTML files directly from your hard drive (`file:///`), you must run this tool using a lightweight local web server. 

Fortunately, both macOS and Windows come with tools to do this easily.

### Option 1: macOS / Linux (using Python)

macOS comes with Python pre-installed. You can start a local server with a single command.

1. Open the **Terminal** app.
2. Navigate to the directory where you saved this project:
   ```bash
   cd /path/to/yt-search-tool
   ```
3. Run the following command to start a local server:
   ```bash
   python3 -m http.server 8000
   ```
4. Open your web browser and go to: [http://localhost:8000](http://localhost:8000)

### Option 2: Windows (using Python)

If you have Python installed on Windows, the process is identical.

1. Open **Command Prompt** or **PowerShell**.
2. Navigate to the directory:
   ```cmd
   cd C:\path\to\yt-search-tool
   ```
3. Start the server:
   ```cmd
   python -m http.server 8000
   ```
4. Open your web browser and go to: [http://localhost:8000](http://localhost:8000)

*(If you don't have Python installed on Windows, you can download it from [python.org](https://www.python.org/downloads/) or simply use the VS Code extension mentioned below).*

### Option 3: Using Visual Studio Code (Windows & Mac)

If you use VS Code as your code editor, this is the easiest method.

1. Open the `yt-search-tool` folder in VS Code.
2. Go to the Extensions tab and install **Live Server** (by Ritwick Dey).
3. Open `index.html` and click the **"Go Live"** button at the very bottom right of the VS Code window.
4. Your browser will automatically open the app on a local server.

---

## FAQ

**Q: Why does my search fail with a "Failed to fetch" error?**
A: This happens if you double-click the `index.html` file and run it directly (`file:///...`). To fix this, follow the instructions above to run the app through a local web server like `localhost:8000`.

**Q: Why are my API keys disabled (blacked out) in the Settings tab?**
A: To protect your API keys, the app requires you to set a Master Password. Click anywhere in the API section or click the "Set Master Password" button in the top right to create one. Once set, your keys will unlock and you can enter them.

**Q: Do I need both a SerpAPI and an Apify key?**
A: No, you only need one! You can toggle between them in the Search Options bar. SerpAPI is faster for general queries, while Apify's YouTube Scraper is powerful for deep data extraction.

**Q: Is my Master Password recoverable?**
A: No. Because your keys are encrypted locally on your machine, there is no server or database to reset your password. If you forget it, you will need to click "Reset All" in the Settings tab, which will erase your stored keys, and you will need to re-enter them with a new password.

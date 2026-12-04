# bmk-badp
BMK Autonomous Development Platform

## Foundational architecture

### AI Reasoning Enhancements
- **Higher temperature**: The AI model operates at an increased temperature setting to produce more creative and diverse outputs.
- **System prompt**: A comprehensive system prompt guides the AI's behavior, ensuring alignment with platform goals.
- **Retry logic**: Automatic retries handle transient failures, improving robustness of AI-driven tasks.
- **Loop guard**: Safeguards prevent infinite loops during reasoning cycles.
- **Debug logging**: Detailed debug logs capture reasoning steps, facilitating troubleshooting and insight into AI decisions.
Read [Master Architecture & Evolution Blueprint](docs/MASTER_BLUEPRINT.md) before planning or executing tasks. See [Operating charter](docs/operating-charter.md) for the short runtime policy.

## Website

Open the web UI at `public/index.html` (or run the dev server) to explore the chat and engineering previews.

# Standalone LangChain host for the Reservation Domain Agent (lab Section 3).
#
# Dependencies: pip install -r requirements.txt (in this folder, inside a venv)
# Needs a .env file in this folder with XAI_API_KEY=<your key> -- never commit it.
# Needs reservation-service already running on :8080, with its MCP tools
# registered at http://localhost:8080/mcp.
#
# Run directly: python agent.py

import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

import asyncio
from langchain.agents import create_agent
from langchain.mcp import MCPAdapter
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver

# ---------- Configuration ----------

MCP_SERVER_URL = "http://localhost:8080/mcp"
GROK_MODEL = "xai:grok-4.6"
# Paid x-ai/grok-4.6 402s on a $0 OpenRouter balance. :free models are $0
# and still advertise tool calling (OpenRouter catalog, Dec 2026).
OPENROUTER_FREE_MODEL = "nvidia/nemotron-3.5-lightning:free"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_THREAD_ID = "reservation-chat-1"

SYSTEM_PROMPT = (
    "You are the Reservation Domain Agent's assistant for Breezewood Hotels. "
    "Use conversation history to understand follow-up questions. "
    "Never invent a capacity, availability or booking number -- every such "
    "fact must come from calling one of the three tools. "
    "For current capacity, availability or booking information, call the "
    "appropriate tool again rather than assuming an earlier result still "
    "holds. "
    "If a tool call is rejected, report its reason unchanged rather than "
    "retrying with a different quantity."
)

# ---------- Agent (built once on first ask, then reused) ----------

_adapter = None
_agent = None
_memory = None


def _chat_model():
    """Use Grok via xAI, or a free OpenRouter model when XAI_API_KEY is sk-or-."""
    api_key = os.environ.get("XAI_API_KEY") or ""
    api_base = os.environ.get("XAI_API_BASE") or ""
    if api_key.startswith("sk-or-") or "openrouter.ai" in api_base:
        return ChatOpenAI(
            model=os.environ.get("XAI_MODEL", OPENROUTER_FREE_MODEL),
            api_key=api_key,
            base_url=api_base or OPENROUTER_BASE_URL,
            max_tokens=2048,
            default_headers={
                "HTTP-Referer": "http://localhost",
                "X-Title": "Breezewood Reservation Agent",
            },
        )
    return GROK_MODEL


async def _get_agent():
    global _adapter, _agent, _memory
    if _agent is None:
        if not os.environ.get("XAI_API_KEY"):
            raise RuntimeError(
                "XAI_API_KEY is missing. Add it to the .env file "
                "beside agent.py."
            )
        _adapter = MCPAdapter(MCP_SERVER_URL)
        await _adapter.__aenter__()
        mcp_tools = await _adapter.list_tools()
        print("MCP tools:", [tool.name for tool in mcp_tools])
        _memory = InMemorySaver()
        _agent = create_agent(
            model=_chat_model(),
            tools=mcp_tools,
            system_prompt=SYSTEM_PROMPT,
            checkpointer=_memory,
        )
    return _agent


async def ask(question: str, thread_id: str) -> str:
    """Ask a question using the history associated with thread_id.

    Reuse the same thread_id to continue a conversation.
    Use a different thread_id for a separate conversation.
    The agent and its InMemorySaver are built on the first call and reused.
    """
    agent = await _get_agent()
    result = await agent.ainvoke(
        {"messages": [{"role": "user", "content": question}]},
        config={"configurable": {"thread_id": thread_id}},
    )
    return result["messages"][-1].content


async def _main():
    thread_id = DEFAULT_THREAD_ID
    print("\nBreezewood Hotels Reservation Assistant")
    print("Ask follow-up questions in the same conversation.")
    print("Type 'exit' to finish.\n")

    while True:
        question = input("\nEnter your question: ")
        if question.lower() == "exit":
            break
        try:
            answer = await ask(question, thread_id=thread_id)
            print("\nAgent response:")
            print(answer)
        except Exception as exc:
            print(f"\nAgent error: {exc}")


if __name__ == "__main__":
    asyncio.run(_main())

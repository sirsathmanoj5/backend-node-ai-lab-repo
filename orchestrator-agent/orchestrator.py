# Orchestrator Agent -- Section 6.
# Reaches reservation-service (Section 5 A2A) and the Peripheral Services
# Agent (a2a-sdk on :9002). Never calls MCP or reservation-service REST.
#
# Dependencies: pip install -r requirements.txt (in this folder, inside a venv)
# Needs a .env file in this folder with XAI_API_KEY=<your key> -- never commit it.
# Needs reservation-service on :8080 and peripheral_agent.py on :9002.
#
# Run directly: python orchestrator.py

import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

import asyncio
from uuid import uuid4

import httpx
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver

# ---------- Configuration ----------

RESERVATION_BASE_URL = "http://localhost:8080"
PERIPHERAL_BASE_URL = "http://127.0.0.1:9002"
GROK_MODEL = "xai:grok-4.6"
OPENROUTER_FREE_MODEL = "nvidia/nemotron-3.5-lightning:free"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_THREAD_ID = "orchestrator-chat-1"

SYSTEM_PROMPT = (
    "You are the Orchestrator Agent for Breezewood Hotel, coordinating two "
    "independent agents over A2A. "
    "Use the reservation tool for capacity, availability or booking "
    "questions -- its skill names are get_capacity, check_availability and "
    "create_reservation. create_reservation needs \"confirmed\": true in its "
    "input, and only after the user has confirmed. "
    "Use the amenity tool for rooftop pool, spa or gym questions. "
    "Call both tools when a request spans both. "
    "Never answer from memory what a tool call could confirm instead."
)

# ---------- Reservation-service A2A client (Section 5) ----------


async def ask_reservation_agent(skill: str, input: dict) -> dict:
    """Call reservation-service's existing A2A interface: agent-card + /a2a/tasks.

    Returns the task's output on success. Raises with the task's own error
    text, unchanged, if the task's status is "failed".
    """
    async with httpx.AsyncClient(timeout=30.0) as client:
        card_response = await client.get(
            f"{RESERVATION_BASE_URL}/.well-known/agent-card.json"
        )
        card_response.raise_for_status()

        task_response = await client.post(
            f"{RESERVATION_BASE_URL}/a2a/tasks",
            json={"skill": skill, "input": input},
        )
        task_response.raise_for_status()

    task = task_response.json()
    if task.get("status") == "failed":
        raise RuntimeError(task.get("error"))
    return task.get("output")


# ---------- Peripheral Services Agent A2A client (a2a-sdk JSONRPC) ----------


async def ask_peripheral_agent(question: str) -> str:
    """Call the Peripheral Services Agent over its a2a-sdk JSONRPC interface."""
    async with httpx.AsyncClient(timeout=90.0) as client:
        card_response = await client.get(
            f"{PERIPHERAL_BASE_URL}/.well-known/agent-card.json"
        )
        card_response.raise_for_status()
        card = card_response.json()

        interface = next(
            item
            for item in card["supportedInterfaces"]
            if item["protocolBinding"] == "JSONRPC"
            and item["protocolVersion"] == "1.0"
        )

        response = await client.post(
            interface["url"],
            headers={"A2A-Version": "1.0"},
            json={
                "jsonrpc": "2.0",
                "id": str(uuid4()),
                "method": "SendMessage",
                "params": {
                    "message": {
                        "messageId": str(uuid4()),
                        "role": "ROLE_USER",
                        "parts": [{"text": question}],
                    }
                },
            },
        )
        response.raise_for_status()

    payload = response.json()
    if "error" in payload:
        raise RuntimeError(f"Peripheral agent request failed: {payload['error']}")

    parts = payload["result"]["message"]["parts"]
    return "\n".join(part["text"] for part in parts if "text" in part)


# ---------- LangChain tools wrapping the two A2A clients ----------


@tool
async def reservation_tool(skill: str, input: dict) -> str:
    """Ask the Reservation Domain Agent about capacity, availability, or create a booking.

    skill is one of: get_capacity, check_availability, create_reservation.
    input carries the arguments for that skill (propertyId, roomType, rooms,
    and for create_reservation also guestName, guestEmail, checkIn, checkOut,
    confirmed).
    """
    result = await ask_reservation_agent(skill, input)
    return str(result)


@tool
async def amenity_tool(question: str) -> str:
    """Ask the Peripheral Services Agent about rooftop pool, spa or gym hours and access."""
    return await ask_peripheral_agent(question)


# ---------- Orchestrator (built once on first ask, then reused) ----------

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
                "X-Title": "Breezewood Orchestrator",
            },
        )
    return GROK_MODEL


def _get_agent():
    global _agent, _memory
    if _agent is None:
        if not os.environ.get("XAI_API_KEY"):
            raise RuntimeError(
                "XAI_API_KEY is missing. Add it to the .env file beside "
                "orchestrator.py."
            )
        _memory = InMemorySaver()
        _agent = create_agent(
            model=_chat_model(),
            tools=[reservation_tool, amenity_tool],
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
    agent = _get_agent()
    result = await agent.ainvoke(
        {"messages": [{"role": "user", "content": question}]},
        config={"configurable": {"thread_id": thread_id}},
    )
    return result["messages"][-1].content


async def _main():
    thread_id = DEFAULT_THREAD_ID
    print("\nBreezewood Hotels Orchestrator")
    print("Ask about bookings, amenities, or both. Type 'exit' to finish.\n")

    while True:
        question = input("\nEnter your question: ")
        if question.lower() == "exit":
            break
        try:
            answer = await ask(question, thread_id=thread_id)
            print("\nOrchestrator response:")
            print(answer)
        except Exception as exc:
            print(f"\nOrchestrator error: {exc}")


if __name__ == "__main__":
    asyncio.run(_main())

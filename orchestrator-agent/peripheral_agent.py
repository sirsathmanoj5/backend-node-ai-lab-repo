# Peripheral Services Agent -- Section 6.
# Standalone: hotel amenities only. No reservation-service, MCP, or database.
#
# Dependencies: pip install -r requirements.txt (in this folder, inside a venv)
# Needs a .env file in this folder with XAI_API_KEY=<your key> -- never commit it.
#
# Run directly: python peripheral_agent.py
# Serves on http://127.0.0.1:9002

import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

from uuid import uuid4

import uvicorn
from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCapabilities, AgentCard, AgentInterface, AgentSkill
from a2a.utils.errors import InvalidParamsError, UnsupportedOperationError
from langchain.agents import create_agent
from langchain_openai import ChatOpenAI
from langgraph.checkpoint.memory import InMemorySaver
from starlette.applications import Starlette

HOST = "127.0.0.1"
PORT = 9002
RPC_PATH = "/a2a"
GROK_MODEL = "xai:grok-4.6"
OPENROUTER_FREE_MODEL = "nvidia/nemotron-3.5-lightning:free"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

# Hardcoded on purpose -- this agent is its own system of record for amenities.
AMENITIES = {
    "rooftop pool": {
        "hours": "7:00 a.m. to 9:00 p.m. daily, local hotel time",
        "access": "Registered hotel guests only",
    },
    "spa": {
        "hours": "10:00 a.m. to 8:00 p.m. daily, local hotel time",
        "access": "Advance appointment required",
    },
    "gym": {
        "hours": "24 hours, daily",
        "access": "Registered hotel guests only, key-card entry",
    },
}


def get_amenity_details(amenity: str) -> dict[str, str]:
    """Look up hours and access rules for the rooftop pool, spa, or gym."""
    record = AMENITIES.get(amenity.strip().lower())
    if record is None:
        return {"error": f"No amenity record found for {amenity}."}
    return record


SYSTEM_PROMPT = (
    "You are the Amenities Agent for Breezewood Hotel. "
    "Always call get_amenity_details before answering a question about "
    "amenity hours or access. Trust only the tool's result. "
    "If the amenity is unclear, ask for clarification. "
    "If the records do not cover what was asked, say so plainly."
)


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
                "X-Title": "Breezewood Amenities Agent",
            },
        )
    return GROK_MODEL


class AmenitiesExecutor(AgentExecutor):
    def __init__(self, agent):
        self.agent = agent

    async def execute(self, context, event_queue):
        question = context.get_user_input().strip()
        if not question:
            raise InvalidParamsError("Send a non-empty text question.")

        context_id = context.context_id or str(uuid4())
        result = await self.agent.ainvoke(
            {"messages": [{"role": "user", "content": question}]},
            config={"configurable": {"thread_id": context_id}},
        )

        answer = result["messages"][-1].content
        await event_queue.enqueue_event(new_text_message(answer, context_id=context_id))

    async def cancel(self, context, event_queue):
        raise UnsupportedOperationError("This agent returns direct replies.")


def build_app() -> Starlette:
    amenities_agent = create_agent(
        model=_chat_model(),
        tools=[get_amenity_details],
        checkpointer=InMemorySaver(),
        system_prompt=SYSTEM_PROMPT,
    )
    agent_card = AgentCard(
        name="Breezewood Amenities Agent",
        description="Answers rooftop pool, spa and gym questions for Breezewood Hotel.",
        version="1.0.0",
        default_input_modes=["text/plain"],
        default_output_modes=["text/plain"],
        capabilities=AgentCapabilities(streaming=False),
        supported_interfaces=[
            AgentInterface(
                url=f"http://{HOST}:{PORT}{RPC_PATH}",
                protocol_binding="JSONRPC",
                protocol_version="1.0",
            )
        ],
        skills=[
            AgentSkill(
                id="rooftop-pool",
                name="Rooftop pool",
                description="Looks up rooftop pool hours and access rules.",
                tags=["hotel", "amenities", "pool"],
                examples=["Is the rooftop pool open after 7 p.m. on Saturday?"],
            ),
            AgentSkill(
                id="spa",
                name="Spa",
                description="Looks up spa hours and access rules.",
                tags=["hotel", "amenities", "spa"],
                examples=["Do I need an appointment for the spa?"],
            ),
            AgentSkill(
                id="gym",
                name="Gym",
                description="Looks up gym hours and access rules.",
                tags=["hotel", "amenities", "gym"],
                examples=["Is the gym open overnight?"],
            ),
        ],
    )
    handler = DefaultRequestHandler(
        agent_executor=AmenitiesExecutor(amenities_agent),
        task_store=InMemoryTaskStore(),
        agent_card=agent_card,
    )
    return Starlette(
        routes=[
            *create_agent_card_routes(agent_card),
            *create_jsonrpc_routes(handler, rpc_url=RPC_PATH),
        ]
    )


if __name__ == "__main__":
    if not os.getenv("XAI_API_KEY"):
        raise SystemExit("Set XAI_API_KEY in the .env file before starting the server.")
    uvicorn.run(build_app(), host=HOST, port=PORT)

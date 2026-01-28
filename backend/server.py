from fastapi import FastAPI, APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Literal
import uuid
from datetime import datetime, timezone
import json
import asyncio

from groq import Groq
import httpx

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Groq client
groq_client = Groq(api_key=os.environ.get('GROQ_API_KEY'))

# Create the main app
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ==================== Models ====================

class Message(BaseModel):
    role: Literal["user", "assistant", "system"]
    content: str
    timestamp: Optional[str] = None

class Conversation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str = "New Chat"
    messages: List[Message] = []
    model_provider: str = "groq"
    model_name: str = "llama-3.3-70b-versatile"
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class ConversationCreate(BaseModel):
    model_provider: str = "groq"
    model_name: str = "llama-3.3-70b-versatile"

class ChatRequest(BaseModel):
    conversation_id: str
    message: str
    model_provider: str = "groq"
    model_name: str = "llama-3.3-70b-versatile"
    system_prompt: Optional[str] = "You are a helpful AI assistant."

class ModelConfig(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    provider: str
    name: str
    endpoint: Optional[str] = None
    api_key: Optional[str] = None
    is_default: bool = False

# ==================== Model Providers ====================

AVAILABLE_MODELS = {
    "groq": [
        {"name": "llama-3.3-70b-versatile", "display": "Llama 3.3 70B"},
        {"name": "llama-3.1-8b-instant", "display": "Llama 3.1 8B"},
        {"name": "mixtral-8x7b-32768", "display": "Mixtral 8x7B"},
        {"name": "gemma2-9b-it", "display": "Gemma 2 9B"},
    ],
    "ollama": [
        {"name": "llama3.2", "display": "Llama 3.2"},
        {"name": "mistral", "display": "Mistral"},
        {"name": "codellama", "display": "Code Llama"},
        {"name": "phi3", "display": "Phi-3"},
    ],
    "custom": []
}

# ==================== Chat Logic ====================

async def stream_groq_response(messages: List[dict], model: str):
    """Stream response from Groq API"""
    try:
        stream = groq_client.chat.completions.create(
            model=model,
            messages=messages,
            stream=True,
            max_tokens=4096,
        )
        
        for chunk in stream:
            if chunk.choices[0].delta.content:
                yield f"data: {json.dumps({'content': chunk.choices[0].delta.content})}\n\n"
        
        yield "data: [DONE]\n\n"
    except Exception as e:
        logger.error(f"Groq streaming error: {e}")
        yield f"data: {json.dumps({'error': str(e)})}\n\n"

async def stream_ollama_response(messages: List[dict], model: str, endpoint: str = "http://localhost:11434"):
    """Stream response from Ollama API"""
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream(
                "POST",
                f"{endpoint}/api/chat",
                json={"model": model, "messages": messages, "stream": True}
            ) as response:
                async for line in response.aiter_lines():
                    if line:
                        data = json.loads(line)
                        if "message" in data and "content" in data["message"]:
                            yield f"data: {json.dumps({'content': data['message']['content']})}\n\n"
                        if data.get("done"):
                            yield "data: [DONE]\n\n"
    except Exception as e:
        logger.error(f"Ollama streaming error: {e}")
        yield f"data: {json.dumps({'error': str(e)})}\n\n"

async def stream_custom_response(messages: List[dict], model: str, endpoint: str, api_key: Optional[str] = None):
    """Stream response from custom OpenAI-compatible API"""
    try:
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream(
                "POST",
                f"{endpoint}/v1/chat/completions",
                headers=headers,
                json={"model": model, "messages": messages, "stream": True}
            ) as response:
                async for line in response.aiter_lines():
                    if line.startswith("data: "):
                        data_str = line[6:]
                        if data_str == "[DONE]":
                            yield "data: [DONE]\n\n"
                        else:
                            try:
                                data = json.loads(data_str)
                                if "choices" in data and data["choices"]:
                                    delta = data["choices"][0].get("delta", {})
                                    if "content" in delta:
                                        yield f"data: {json.dumps({'content': delta['content']})}\n\n"
                            except json.JSONDecodeError:
                                pass
    except Exception as e:
        logger.error(f"Custom API streaming error: {e}")
        yield f"data: {json.dumps({'error': str(e)})}\n\n"

# ==================== API Routes ====================

@api_router.get("/")
async def root():
    return {"message": "AI Commander API"}

@api_router.get("/models")
async def get_models():
    """Get available models by provider"""
    # Also get custom models from DB
    custom_models = await db.model_configs.find({"provider": "custom"}, {"_id": 0}).to_list(100)
    models = {**AVAILABLE_MODELS}
    models["custom"] = custom_models
    return models

@api_router.post("/models/custom", response_model=ModelConfig)
async def add_custom_model(config: ModelConfig):
    """Add a custom model endpoint"""
    doc = config.model_dump()
    await db.model_configs.insert_one(doc)
    return config

@api_router.delete("/models/custom/{model_id}")
async def delete_custom_model(model_id: str):
    """Delete a custom model"""
    result = await db.model_configs.delete_one({"id": model_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Model not found")
    return {"status": "deleted"}

# ==================== Conversation Routes ====================

@api_router.post("/conversations", response_model=Conversation)
async def create_conversation(data: ConversationCreate):
    """Create a new conversation"""
    conv = Conversation(
        model_provider=data.model_provider,
        model_name=data.model_name
    )
    doc = conv.model_dump()
    await db.conversations.insert_one(doc)
    return conv

@api_router.get("/conversations", response_model=List[Conversation])
async def get_conversations():
    """Get all conversations"""
    conversations = await db.conversations.find({}, {"_id": 0}).sort("updated_at", -1).to_list(100)
    return conversations

@api_router.get("/conversations/{conversation_id}", response_model=Conversation)
async def get_conversation(conversation_id: str):
    """Get a specific conversation"""
    conv = await db.conversations.find_one({"id": conversation_id}, {"_id": 0})
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv

@api_router.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    """Delete a conversation"""
    result = await db.conversations.delete_one({"id": conversation_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"status": "deleted"}

@api_router.patch("/conversations/{conversation_id}/title")
async def update_conversation_title(conversation_id: str, title: str):
    """Update conversation title"""
    result = await db.conversations.update_one(
        {"id": conversation_id},
        {"$set": {"title": title, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"status": "updated"}

# ==================== Chat Routes ====================

@api_router.post("/chat")
async def chat(request: ChatRequest):
    """Stream chat response"""
    # Get or create conversation
    conv = await db.conversations.find_one({"id": request.conversation_id}, {"_id": 0})
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    
    # Add user message
    user_msg = Message(
        role="user",
        content=request.message,
        timestamp=datetime.now(timezone.utc).isoformat()
    )
    
    # Build messages array for LLM
    messages = [{"role": "system", "content": request.system_prompt}]
    for msg in conv.get("messages", []):
        messages.append({"role": msg["role"], "content": msg["content"]})
    messages.append({"role": "user", "content": request.message})
    
    # Update conversation with user message
    await db.conversations.update_one(
        {"id": request.conversation_id},
        {
            "$push": {"messages": user_msg.model_dump()},
            "$set": {
                "updated_at": datetime.now(timezone.utc).isoformat(),
                "model_provider": request.model_provider,
                "model_name": request.model_name
            }
        }
    )
    
    # Auto-generate title from first message
    if len(conv.get("messages", [])) == 0:
        title = request.message[:50] + ("..." if len(request.message) > 50 else "")
        await db.conversations.update_one(
            {"id": request.conversation_id},
            {"$set": {"title": title}}
        )
    
    # Select streaming function based on provider
    if request.model_provider == "groq":
        stream_fn = stream_groq_response(messages, request.model_name)
    elif request.model_provider == "ollama":
        stream_fn = stream_ollama_response(messages, request.model_name)
    elif request.model_provider == "custom":
        # Get custom model config
        custom_config = await db.model_configs.find_one({"name": request.model_name}, {"_id": 0})
        if not custom_config:
            raise HTTPException(status_code=404, detail="Custom model not found")
        stream_fn = stream_custom_response(
            messages, 
            request.model_name, 
            custom_config.get("endpoint", ""),
            custom_config.get("api_key")
        )
    else:
        raise HTTPException(status_code=400, detail="Invalid model provider")
    
    async def response_generator():
        full_response = ""
        async for chunk in stream_fn.__aiter__() if hasattr(stream_fn, '__aiter__') else stream_fn:
            yield chunk
            # Parse chunk to accumulate response
            if chunk.startswith("data: ") and "[DONE]" not in chunk:
                try:
                    data = json.loads(chunk[6:])
                    if "content" in data:
                        full_response += data["content"]
                except:
                    pass
        
        # Save assistant response to DB
        if full_response:
            assistant_msg = Message(
                role="assistant",
                content=full_response,
                timestamp=datetime.now(timezone.utc).isoformat()
            )
            await db.conversations.update_one(
                {"id": request.conversation_id},
                {"$push": {"messages": assistant_msg.model_dump()}}
            )
    
    return StreamingResponse(
        response_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()

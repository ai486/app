import { useState, useEffect, useRef, useCallback } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import { Toaster, toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import {
  Plus,
  MessageSquare,
  Trash2,
  Settings2,
  ChevronDown,
  ArrowUp,
  Sparkles,
  Menu,
  X,
  Zap,
  Server,
  Globe,
  User,
  Bot,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "./components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { ScrollArea } from "./components/ui/scroll-area";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// Provider icons mapping
const ProviderIcon = ({ provider, className }) => {
  switch (provider) {
    case "groq":
      return <Zap className={className} />;
    case "ollama":
      return <Server className={className} />;
    case "custom":
      return <Globe className={className} />;
    default:
      return <Sparkles className={className} />;
  }
};

// Code block component with copy functionality
const CodeBlock = ({ language, children }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(children);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative group">
      <button
        onClick={handleCopy}
        className="absolute right-2 top-2 p-1.5 rounded bg-muted hover:bg-muted-foreground/20 opacity-0 group-hover:opacity-100 transition-opacity"
        data-testid="copy-code-btn"
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
      <SyntaxHighlighter
        language={language || "text"}
        style={oneDark}
        customStyle={{
          margin: 0,
          padding: "1rem",
          borderRadius: "0.375rem",
          fontSize: "0.75rem",
          background: "hsl(var(--muted) / 0.5)",
        }}
      >
        {children}
      </SyntaxHighlighter>
    </div>
  );
};

// Message component
const ChatMessage = ({ message, isStreaming }) => {
  const isUser = message.role === "user";

  return (
    <div className="message animate-fade-in" data-testid={`message-${message.role}`}>
      <div className={`message-avatar ${message.role}`}>
        {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
      </div>
      <div className="message-content">
        <div className="message-role">{isUser ? "You" : "Assistant"}</div>
        <div className={`prose-chat ${isStreaming ? "cursor-blink" : ""}`}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              code({ node, inline, className, children, ...props }) {
                const match = /language-(\w+)/.exec(className || "");
                return !inline && match ? (
                  <CodeBlock language={match[1]}>
                    {String(children).replace(/\n$/, "")}
                  </CodeBlock>
                ) : (
                  <code className={className} {...props}>
                    {children}
                  </code>
                );
              },
            }}
          >
            {message.content}
          </ReactMarkdown>
        </div>
      </div>
    </div>
  );
};

// Sidebar component
const Sidebar = ({
  conversations,
  activeConversation,
  onSelect,
  onNew,
  onDelete,
  isOpen,
  onClose,
}) => {
  return (
    <>
      {isOpen && <div className="sidebar-overlay md:hidden" onClick={onClose} />}
      <div className={`sidebar ${isOpen ? "open" : ""}`} data-testid="sidebar">
        <div className="sidebar-header">
          <Button
            onClick={onNew}
            className="w-full justify-start gap-2"
            variant="outline"
            data-testid="new-chat-btn"
          >
            <Plus className="w-4 h-4" />
            New Chat
          </Button>
        </div>
        <ScrollArea className="sidebar-content">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              className={`conversation-item ${
                activeConversation?.id === conv.id ? "active" : ""
              }`}
              onClick={() => onSelect(conv)}
              data-testid={`conversation-${conv.id}`}
            >
              <MessageSquare className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <span className="conversation-item-title">{conv.title}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(conv.id);
                }}
                className="p-1 hover:bg-destructive/20 rounded opacity-0 group-hover:opacity-100"
                data-testid={`delete-conversation-${conv.id}`}
              >
                <Trash2 className="w-3.5 h-3.5 text-muted-foreground hover:text-destructive" />
              </button>
            </div>
          ))}
          {conversations.length === 0 && (
            <div className="text-center text-muted-foreground text-sm py-8">
              No conversations yet
            </div>
          )}
        </ScrollArea>
        <div className="sidebar-footer">
          <div className="text-xs text-muted-foreground">AI Commander v1.0</div>
        </div>
      </div>
    </>
  );
};

// Model selector component
const ModelSelector = ({ models, selectedProvider, selectedModel, onChange }) => {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="model-selector-trigger" data-testid="model-selector">
          <ProviderIcon provider={selectedProvider} className="w-4 h-4" />
          <span>{selectedModel}</span>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64" data-testid="model-dropdown">
        {/* Groq Models */}
        <DropdownMenuLabel className="flex items-center gap-2">
          <Zap className="w-4 h-4" /> Groq
        </DropdownMenuLabel>
        {models.groq?.map((model) => (
          <DropdownMenuItem
            key={model.name}
            onClick={() => onChange("groq", model.name)}
            data-testid={`model-option-${model.name}`}
          >
            {model.display || model.name}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />

        {/* Ollama Models */}
        <DropdownMenuLabel className="flex items-center gap-2">
          <Server className="w-4 h-4" /> Ollama (Local)
        </DropdownMenuLabel>
        {models.ollama?.map((model) => (
          <DropdownMenuItem
            key={model.name}
            onClick={() => onChange("ollama", model.name)}
            data-testid={`model-option-${model.name}`}
          >
            {model.display || model.name}
          </DropdownMenuItem>
        ))}

        {/* Custom Models */}
        {models.custom?.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-2">
              <Globe className="w-4 h-4" /> Custom
            </DropdownMenuLabel>
            {models.custom.map((model) => (
              <DropdownMenuItem
                key={model.name}
                onClick={() => onChange("custom", model.name)}
                data-testid={`model-option-${model.name}`}
              >
                {model.name}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// Settings dialog
const SettingsDialog = ({ open, onClose, onAddCustomModel }) => {
  const [endpoint, setEndpoint] = useState("");
  const [modelName, setModelName] = useState("");
  const [apiKey, setApiKey] = useState("");

  const handleAddModel = () => {
    if (!endpoint || !modelName) {
      toast.error("Endpoint and model name are required");
      return;
    }
    onAddCustomModel({ endpoint, name: modelName, apiKey, provider: "custom" });
    setEndpoint("");
    setModelName("");
    setApiKey("");
    toast.success("Custom model added");
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent data-testid="settings-dialog">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Configure custom model endpoints</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="settings-section">
            <div className="settings-section-title">Add Custom Model</div>
            <div className="space-y-3">
              <div>
                <Label htmlFor="endpoint">API Endpoint</Label>
                <Input
                  id="endpoint"
                  placeholder="https://api.example.com"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  data-testid="custom-endpoint-input"
                />
              </div>
              <div>
                <Label htmlFor="modelName">Model Name</Label>
                <Input
                  id="modelName"
                  placeholder="gpt-4, llama-2, etc."
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  data-testid="custom-model-input"
                />
              </div>
              <div>
                <Label htmlFor="apiKey">API Key (optional)</Label>
                <Input
                  id="apiKey"
                  type="password"
                  placeholder="sk-..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  data-testid="custom-apikey-input"
                />
              </div>
              <Button onClick={handleAddModel} className="w-full" data-testid="add-custom-model-btn">
                Add Model
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

// Main Chat component
const ChatPage = () => {
  const [conversations, setConversations] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [models, setModels] = useState({ groq: [], ollama: [], custom: [] });
  const [selectedProvider, setSelectedProvider] = useState("groq");
  const [selectedModel, setSelectedModel] = useState("llama-3.3-70b-versatile");
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  // Fetch models
  const fetchModels = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/models`);
      setModels(response.data);
    } catch (error) {
      console.error("Error fetching models:", error);
    }
  }, []);

  // Fetch conversations
  const fetchConversations = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/conversations`);
      setConversations(response.data);
    } catch (error) {
      console.error("Error fetching conversations:", error);
    }
  }, []);

  useEffect(() => {
    fetchModels();
    fetchConversations();
  }, [fetchModels, fetchConversations]);

  // Scroll to bottom
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [activeConversation?.messages, streamingContent, scrollToBottom]);

  // Create new conversation
  const createConversation = async () => {
    try {
      const response = await axios.post(`${API}/conversations`, {
        model_provider: selectedProvider,
        model_name: selectedModel,
      });
      setConversations((prev) => [response.data, ...prev]);
      setActiveConversation(response.data);
      setSidebarOpen(false);
    } catch (error) {
      toast.error("Failed to create conversation");
    }
  };

  // Delete conversation
  const deleteConversation = async (id) => {
    try {
      await axios.delete(`${API}/conversations/${id}`);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversation?.id === id) {
        setActiveConversation(null);
      }
      toast.success("Conversation deleted");
    } catch (error) {
      toast.error("Failed to delete conversation");
    }
  };

  // Select conversation
  const selectConversation = async (conv) => {
    try {
      const response = await axios.get(`${API}/conversations/${conv.id}`);
      setActiveConversation(response.data);
      setSelectedProvider(response.data.model_provider);
      setSelectedModel(response.data.model_name);
      setSidebarOpen(false);
    } catch (error) {
      toast.error("Failed to load conversation");
    }
  };

  // Handle model change
  const handleModelChange = (provider, model) => {
    setSelectedProvider(provider);
    setSelectedModel(model);
  };

  // Add custom model
  const addCustomModel = async (config) => {
    try {
      await axios.post(`${API}/models/custom`, config);
      fetchModels();
    } catch (error) {
      toast.error("Failed to add custom model");
    }
  };

  // Send message
  const sendMessage = async () => {
    if (!input.trim() || isLoading) return;

    let convId = activeConversation?.id;

    // Create conversation if none exists
    if (!convId) {
      try {
        const response = await axios.post(`${API}/conversations`, {
          model_provider: selectedProvider,
          model_name: selectedModel,
        });
        convId = response.data.id;
        setConversations((prev) => [response.data, ...prev]);
        setActiveConversation(response.data);
      } catch (error) {
        toast.error("Failed to create conversation");
        return;
      }
    }

    const userMessage = input.trim();
    setInput("");
    setIsLoading(true);
    setIsStreaming(true);
    setStreamingContent("");

    // Optimistically add user message
    setActiveConversation((prev) => ({
      ...prev,
      messages: [...(prev?.messages || []), { role: "user", content: userMessage }],
    }));

    try {
      const response = await fetch(`${API}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation_id: convId,
          message: userMessage,
          model_provider: selectedProvider,
          model_name: selectedModel,
        }),
      });

      if (!response.ok) throw new Error("Chat request failed");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6);
            if (data === "[DONE]") continue;
            try {
              const parsed = JSON.parse(data);
              if (parsed.content) {
                fullContent += parsed.content;
                setStreamingContent(fullContent);
              }
              if (parsed.error) {
                toast.error(parsed.error);
              }
            } catch (e) {
              // Ignore parse errors
            }
          }
        }
      }

      // Update conversation with assistant message
      setActiveConversation((prev) => ({
        ...prev,
        messages: [...(prev?.messages || []), { role: "assistant", content: fullContent }],
      }));

      // Refresh conversations to get updated title
      fetchConversations();
    } catch (error) {
      toast.error("Failed to send message");
      console.error(error);
    } finally {
      setIsLoading(false);
      setIsStreaming(false);
      setStreamingContent("");
    }
  };

  // Handle key press
  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "52px";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [input]);

  // Get messages to display
  const displayMessages = activeConversation?.messages || [];

  return (
    <div className="app-container" data-testid="app-container">
      <Sidebar
        conversations={conversations}
        activeConversation={activeConversation}
        onSelect={selectConversation}
        onNew={createConversation}
        onDelete={deleteConversation}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="chat-container">
        {/* Header */}
        <div className="chat-header">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setSidebarOpen(true)}
              data-testid="menu-btn"
            >
              <Menu className="w-5 h-5" />
            </Button>
            <ModelSelector
              models={models}
              selectedProvider={selectedProvider}
              selectedModel={selectedModel}
              onChange={handleModelChange}
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSettingsOpen(true)}
            data-testid="settings-btn"
          >
            <Settings2 className="w-5 h-5" />
          </Button>
        </div>

        {/* Messages */}
        <div className="chat-messages">
          <div className="chat-messages-inner">
            {displayMessages.length === 0 && !streamingContent ? (
              <div className="empty-state" data-testid="empty-state">
                <Sparkles className="empty-state-icon" />
                <h2 className="empty-state-title">Start a conversation</h2>
                <p className="empty-state-description">
                  Choose a model and send a message to begin chatting with AI.
                </p>
              </div>
            ) : (
              <>
                {displayMessages.map((msg, idx) => (
                  <ChatMessage key={idx} message={msg} isStreaming={false} />
                ))}
                {isStreaming && streamingContent && (
                  <ChatMessage
                    message={{ role: "assistant", content: streamingContent }}
                    isStreaming={true}
                  />
                )}
                {isLoading && !streamingContent && (
                  <div className="message animate-fade-in">
                    <div className="message-avatar assistant">
                      <Bot className="w-4 h-4" />
                    </div>
                    <div className="message-content">
                      <div className="message-role">Assistant</div>
                      <div className="loading-dots">
                        <span></span>
                        <span></span>
                        <span></span>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Input */}
        <div className="chat-input-container">
          <div className="chat-input-wrapper">
            <div className="input-wrapper">
              <textarea
                ref={textareaRef}
                className="chat-textarea"
                placeholder="Send a message..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isLoading}
                data-testid="chat-input"
              />
              <button
                className="send-button"
                onClick={sendMessage}
                disabled={!input.trim() || isLoading}
                data-testid="send-btn"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onAddCustomModel={addCustomModel}
      />

      <Toaster position="top-right" richColors />
    </div>
  );
};

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ChatPage />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;

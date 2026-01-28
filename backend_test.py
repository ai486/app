import requests
import sys
import json
import time
from datetime import datetime

class AICommanderAPITester:
    def __init__(self, base_url="https://aicommander-3.preview.emergentagent.com/api"):
        self.base_url = base_url
        self.tests_run = 0
        self.tests_passed = 0
        self.conversation_id = None

    def run_test(self, name, method, endpoint, expected_status, data=None, headers=None):
        """Run a single API test"""
        url = f"{self.base_url}/{endpoint}"
        default_headers = {'Content-Type': 'application/json'}
        if headers:
            default_headers.update(headers)

        self.tests_run += 1
        print(f"\n🔍 Testing {name}...")
        print(f"   URL: {url}")
        
        try:
            if method == 'GET':
                response = requests.get(url, headers=default_headers, timeout=30)
            elif method == 'POST':
                response = requests.post(url, json=data, headers=default_headers, timeout=30)
            elif method == 'DELETE':
                response = requests.delete(url, headers=default_headers, timeout=30)
            elif method == 'PATCH':
                response = requests.patch(url, json=data, headers=default_headers, timeout=30)

            success = response.status_code == expected_status
            if success:
                self.tests_passed += 1
                print(f"✅ Passed - Status: {response.status_code}")
                try:
                    response_data = response.json()
                    print(f"   Response: {json.dumps(response_data, indent=2)[:200]}...")
                    return True, response_data
                except:
                    return True, {}
            else:
                print(f"❌ Failed - Expected {expected_status}, got {response.status_code}")
                try:
                    error_data = response.json()
                    print(f"   Error: {error_data}")
                except:
                    print(f"   Error: {response.text}")
                return False, {}

        except Exception as e:
            print(f"❌ Failed - Error: {str(e)}")
            return False, {}

    def test_root_endpoint(self):
        """Test root API endpoint"""
        return self.run_test("Root API", "GET", "", 200)

    def test_get_models(self):
        """Test getting available models"""
        success, response = self.run_test("Get Models", "GET", "models", 200)
        if success:
            # Verify model structure
            if 'groq' in response and 'ollama' in response and 'custom' in response:
                print("   ✅ Model structure is correct")
                return True
            else:
                print("   ❌ Model structure is incorrect")
                return False
        return False

    def test_create_conversation(self):
        """Test creating a new conversation"""
        data = {
            "model_provider": "groq",
            "model_name": "llama-3.3-70b-versatile"
        }
        success, response = self.run_test("Create Conversation", "POST", "conversations", 200, data)
        if success and 'id' in response:
            self.conversation_id = response['id']
            print(f"   ✅ Conversation created with ID: {self.conversation_id}")
            return True
        return False

    def test_get_conversations(self):
        """Test getting all conversations"""
        return self.run_test("Get Conversations", "GET", "conversations", 200)

    def test_get_specific_conversation(self):
        """Test getting a specific conversation"""
        if not self.conversation_id:
            print("❌ No conversation ID available")
            return False
        return self.run_test("Get Specific Conversation", "GET", f"conversations/{self.conversation_id}", 200)

    def test_chat_streaming(self):
        """Test chat streaming functionality"""
        if not self.conversation_id:
            print("❌ No conversation ID available")
            return False
        
        data = {
            "conversation_id": self.conversation_id,
            "message": "Hello! Can you tell me a short joke?",
            "model_provider": "groq",
            "model_name": "llama-3.3-70b-versatile"
        }
        
        print(f"\n🔍 Testing Chat Streaming...")
        url = f"{self.base_url}/chat"
        
        try:
            response = requests.post(
                url, 
                json=data, 
                headers={'Content-Type': 'application/json'},
                stream=True,
                timeout=60
            )
            
            if response.status_code == 200:
                print("✅ Chat request successful, checking stream...")
                content_received = False
                full_response = ""
                
                for line in response.iter_lines():
                    if line:
                        line_str = line.decode('utf-8')
                        if line_str.startswith('data: '):
                            data_part = line_str[6:]
                            if data_part == '[DONE]':
                                print("   ✅ Stream completed successfully")
                                break
                            try:
                                parsed = json.loads(data_part)
                                if 'content' in parsed:
                                    content_received = True
                                    full_response += parsed['content']
                                    print(f"   📝 Received: {parsed['content'][:50]}...")
                                elif 'error' in parsed:
                                    print(f"   ❌ Stream error: {parsed['error']}")
                                    return False
                            except json.JSONDecodeError:
                                pass
                
                if content_received:
                    self.tests_passed += 1
                    print(f"   ✅ Full response received ({len(full_response)} chars)")
                    return True
                else:
                    print("   ❌ No content received in stream")
                    return False
            else:
                print(f"❌ Chat request failed - Status: {response.status_code}")
                return False
                
        except Exception as e:
            print(f"❌ Chat streaming error: {str(e)}")
            return False
        finally:
            self.tests_run += 1

    def test_add_custom_model(self):
        """Test adding a custom model"""
        data = {
            "provider": "custom",
            "name": "test-model",
            "endpoint": "https://api.example.com",
            "api_key": "test-key"
        }
        success, response = self.run_test("Add Custom Model", "POST", "models/custom", 200, data)
        if success and 'id' in response:
            # Store the model ID for cleanup
            self.custom_model_id = response['id']
            return True
        return False

    def test_delete_custom_model(self):
        """Test deleting a custom model"""
        if hasattr(self, 'custom_model_id'):
            return self.run_test("Delete Custom Model", "DELETE", f"models/custom/{self.custom_model_id}", 200)
        else:
            print("❌ No custom model ID available for deletion")
            return False

    def test_delete_conversation(self):
        """Test deleting a conversation"""
        if not self.conversation_id:
            print("❌ No conversation ID available")
            return False
        return self.run_test("Delete Conversation", "DELETE", f"conversations/{self.conversation_id}", 200)

def main():
    print("🚀 Starting AI Commander API Tests")
    print("=" * 50)
    
    tester = AICommanderAPITester()
    
    # Run all tests
    tests = [
        tester.test_root_endpoint,
        tester.test_get_models,
        tester.test_create_conversation,
        tester.test_get_conversations,
        tester.test_get_specific_conversation,
        tester.test_chat_streaming,  # This is the most important test
        tester.test_add_custom_model,
        tester.test_delete_custom_model,
        tester.test_delete_conversation,
    ]
    
    for test in tests:
        try:
            test()
            time.sleep(0.5)  # Small delay between tests
        except Exception as e:
            print(f"❌ Test {test.__name__} failed with exception: {str(e)}")
            tester.tests_run += 1
    
    # Print results
    print("\n" + "=" * 50)
    print(f"📊 Test Results: {tester.tests_passed}/{tester.tests_run} passed")
    
    if tester.tests_passed == tester.tests_run:
        print("🎉 All tests passed!")
        return 0
    else:
        print(f"⚠️  {tester.tests_run - tester.tests_passed} tests failed")
        return 1

if __name__ == "__main__":
    sys.exit(main())
import os

from dotenv import load_dotenv
from google import genai

load_dotenv()  # .env 파일의 값을 환경변수로 불러옴

MODEL = os.getenv("GEMINI_MODEL")  # .env에서 모델 이름 읽기
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))  # .env의 API 키로 클라이언트 생성

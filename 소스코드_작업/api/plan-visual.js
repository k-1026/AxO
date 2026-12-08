/* Vercel 서버 함수: POST /api/plan-visual  →  스토리 비주얼 이미지 한 장 만들기 (로그인 토큰 필요, 기본 꺼짐) */
import { toVercel } from "../server/http.js";
import planVisual from "../server/routes/plan-visual.js";

export default toVercel(planVisual);

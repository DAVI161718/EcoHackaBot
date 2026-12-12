"""Pruebas End-to-End de la API FastAPI (dashboard, movimiento + alerta, What-If, IA, upload y export)."""
from __future__ import annotations

import os
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

# Asegurar que backend/ está en sys.path
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app, load_demo_dataset_if_needed


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_repuestos.db"
    monkeypatch.setenv("DATABASE_PATH", str(db_file))
    load_demo_dataset_if_needed(force=True)
    with TestClient(app) as tc:
        yield tc


def test_full_demo_flow_and_real_time_alert(client: TestClient):
    # 1. Dashboard carga dataset demo con 24 SKUs y 3 bodegas
    resp = client.get("/api/dashboard")
    assert resp.status_code == 200
    dash = resp.json()
    assert dash["kpis"]["total_skus"] == 24
    assert len(dash["warehouses"]) == 3
    assert dash["kpis"]["critical_count"] >= 3

    # 2. Chequeo de impacto previo al retiro de VAL-CR-408
    imp_resp = client.get("/api/materials/VAL-CR-408/impact?mode=out&qty=1")
    assert imp_resp.status_code == 200
    imp = imp_resp.json()
    assert imp["stock_before"] == 3
    assert imp["stock_after"] == 2
    assert imp["severity"] == "danger"
    assert imp["will_trigger_order"] is True

    # 3. Confirmar salida en bodega -> actualiza stock y genera alerta al planificador
    mov_resp = client.post(
        "/api/movements",
        json={
            "material_id": "VAL-CR-408",
            "movement_type": "out",
            "quantity": 1,
            "work_order": "OT-450091",
            "operator": "Carlos Méndez",
        },
    )
    assert mov_resp.status_code == 200
    mov_data = mov_resp.json()
    assert mov_data["updated_material"]["stock_actual"] == 2
    assert mov_data["alert_created"] is not None
    alert_id = mov_data["alert_created"]["id"]

    # 4. Dashboard refleja la alerta activa y el nuevo stock
    dash_after = client.get("/api/dashboard").json()
    assert any(a["id"] == alert_id for a in dash_after["alerts"])

    # Marcar alerta como revisada
    ack_resp = client.post(f"/api/alerts/{alert_id}/ack")
    assert ack_resp.status_code == 200

    # 5. Simulador What-If (+20 días retraso)
    wif_resp = client.post(
        "/api/what-if",
        json={"material_id": "VAL-CR-408", "delay_days": 20, "demand_multiplier": 1.2},
    )
    assert wif_resp.status_code == 200
    wif = wif_resp.json()
    assert wif["item_result"] is not None
    assert wif["item_result"]["sim_rop"] >= wif["item_result"]["base_rop"]

    # 6. Asistente IA de bodega
    chat_resp = client.post(
        "/api/assistant/query",
        json={"question": "¿Dónde está VAL-CR-408 y qué pasa si me llevo 1?"},
    )
    assert chat_resp.status_code == 200
    chat = chat_resp.json()
    assert "VAL-CR-408" in chat["referenced_skus"]
    assert "PAS-C" in chat["answer"]

    # 7. Sobrestock y exportaciones CSV/XLSX
    over_resp = client.get("/api/overstock")
    assert over_resp.status_code == 200
    assert over_resp.json()["total_overstock_skus"] >= 2

    csv_resp = client.get("/api/export/purchase-orders?format=csv")
    assert csv_resp.status_code == 200
    assert "Material_ID_SAP" in csv_resp.text

    xlsx_resp = client.get("/api/export/purchase-orders?format=xlsx")
    assert xlsx_resp.status_code == 200
    assert xlsx_resp.content[:2] == b"PK"


def test_upload_custom_csv_and_reset_demo(client: TestClient):
    cat_csv = (
        "material_id,nombre,categoria,stock_actual,lead_time_dias,costo_unitario,criticidad,bodega\n"
        "NEW-001,Válvula Custom 2in,Válvulas,1,25,9500000,Vital,Planta Piloto\n"
        "NEW-002,Filtro Aceite 5um,Filtración,80,10,300000,Deseable,Planta Piloto\n"
    ).encode("utf-8")
    cons_csv = (
        "material_id,fecha,cantidad_consumida\n"
        "NEW-001,2026-01-15,1\n"
        "NEW-001,2026-02-15,1\n"
        "NEW-001,2026-03-15,2\n"
        "NEW-002,2026-01-15,0\n"
    ).encode("utf-8")

    insp = client.post(
        "/api/dataset/inspect",
        files={"catalog_file": ("cat.csv", cat_csv, "text/csv")},
    )
    assert insp.status_code == 200
    assert "material_id" in insp.json()["catalog_columns"]

    up = client.post(
        "/api/dataset/upload",
        files={
            "catalog_file": ("cat.csv", cat_csv, "text/csv"),
            "consumptions_file": ("cons.csv", cons_csv, "text/csv"),
        },
        data={"dataset_name": "Dataset Oficial Prueba"},
    )
    assert up.status_code == 200
    assert up.json()["dataset"]["total_skus"] == 2

    dash = client.get("/api/dashboard").json()
    assert dash["kpis"]["total_skus"] == 2
    assert dash["materials"][0]["material_id"] == "NEW-001"

    # Restaurar demo
    rst = client.post("/api/dataset/reset-demo")
    assert rst.status_code == 200
    assert rst.json()["dataset"]["total_skus"] == 24


def test_auth_roles_and_what_if_knapsack(client: TestClient):
    # 1. Rechazar credenciales inválidas
    bad = client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
    assert bad.status_code == 401

    # 2. Login admin -> Ecopetrol
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    assert adm.status_code == 200
    adm_data = adm.json()
    assert adm_data["role"] == "admin"
    assert adm_data["theme"] == "ecopetrol"
    adm_headers = {"Authorization": f"Bearer {adm_data['token']}"}

    me_adm = client.get("/api/auth/me", headers=adm_headers)
    assert me_adm.status_code == 200
    assert me_adm.json()["username"] == "admin"

    # 3. Login usuario -> Red Econova
    usr = client.post("/api/auth/login", json={"username": "usuario", "password": "12345678"})
    assert usr.status_code == 200
    usr_data = usr.json()
    assert usr_data["role"] == "warehouse"
    assert usr_data["theme"] == "econova"
    usr_headers = {"Authorization": f"Bearer {usr_data['token']}"}

    # 4. Usuario de bodega no puede resetear/cargar dataset corporativo
    forbidden = client.post("/api/dataset/reset-demo", headers=usr_headers)
    assert forbidden.status_code == 403

    # 5. Admin sí puede y logout revoca token
    ok_reset = client.post("/api/dataset/reset-demo", headers=adm_headers)
    assert ok_reset.status_code == 200

    out = client.post("/api/auth/logout", headers=usr_headers)
    assert out.status_code == 200
    assert client.get("/api/auth/me", headers=usr_headers).status_code == 401

    # 6. What-If de portafolio con Knapsack y KPIs KRONOS
    dash = client.get("/api/dashboard").json()
    assert dash["kpis"]["static_hidden_stockouts_count"] >= 1
    assert dash["materials"][0]["explanation"]["headline"]

    wif_knap = client.post(
        "/api/what-if",
        json={
            "delay_days": 15,
            "demand_multiplier": 1.25,
            "vital_service_level": 0.995,
            "budget_cap": 100000000.0,
        },
    )
    assert wif_knap.status_code == 200
    w_data = wif_knap.json()
    assert w_data["approved_purchase_cop"] <= 100000000.0 + 1e-6
    assert w_data["budget_cut_count"] >= 1
    assert len(w_data["simulated_items"]) == 24


def test_load_official_dataset_endpoint_and_rules(client: TestClient):
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    assert adm.status_code == 200
    headers = {"Authorization": f"Bearer {adm.json()['token']}"}

    res = client.post("/api/dataset/load-official", headers=headers)
    assert res.status_code == 200
    assert res.json()["dataset"]["total_skus"] == 100
    assert res.json()["dataset"]["on_time_delivery_pct"] == 30.6

    dash = client.get("/api/dashboard").json()
    assert dash["kpis"]["total_skus"] == 100
    assert dash["kpis"]["class_counts"]["A"] == 20
    assert dash["kpis"]["class_counts"]["B"] == 20
    assert dash["kpis"]["class_counts"]["C"] == 30
    assert dash["kpis"]["class_counts"]["D"] == 15
    assert dash["kpis"]["class_counts"]["E"] == 15
    assert dash["kpis"]["pending_plans_count"] == 27

    dash_b = client.get("/api/dashboard?ecopetrol_class=B").json()
    assert len(dash_b["materials"]) == 20
    assert all(m["ecopetrol_class"] == "B" for m in dash_b["materials"])


def test_vercel_path_rewrite_and_stateless_auth(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    repo_root = BACKEND_DIR.parent
    if str(repo_root) not in sys.path:
        sys.path.insert(0, str(repo_root))

    db1 = tmp_path / "db_instance_1.db"
    db2 = tmp_path / "db_instance_2.db"
    monkeypatch.setenv("DATABASE_PATH", str(db1))
    load_demo_dataset_if_needed(force=True)

    from api.index import VercelPathRewriteMiddleware

    with TestClient(VercelPathRewriteMiddleware(app)) as tc:
        h = tc.get("/api/index.py?__vercel_path=/api/health")
        assert h.status_code == 200
        assert h.json()["status"] == "ok"

        login_resp = tc.post(
            "/api/index.py?__vercel_path=/api/auth/login",
            json={"username": "admin", "password": "12345678"},
        )
        assert login_resp.status_code == 200
        token = login_resp.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        dash_resp = tc.get(
            "/api/index.py?__vercel_path=/api/dashboard&warehouse=ALL",
            headers=headers,
        )
        assert dash_resp.status_code == 200
        assert dash_resp.json()["kpis"]["total_skus"] == 24

        # Simular segunda instancia serverless con SQLite vacío (solo tokens firmados)
        monkeypatch.setenv("DATABASE_PATH", str(db2))
        load_demo_dataset_if_needed(force=True)
        me_cold = tc.get("/api/index.py?__vercel_path=/api/auth/me", headers=headers)
        assert me_cold.status_code == 200
        assert me_cold.json()["username"] == "admin"

        # Volver a db1 y revocar con logout -> debe invalidar token
        monkeypatch.setenv("DATABASE_PATH", str(db1))
        out = tc.post("/api/index.py?__vercel_path=/api/auth/logout", headers=headers)
        assert out.status_code == 200
        assert tc.get("/api/index.py?__vercel_path=/api/auth/me", headers=headers).status_code == 401


def test_conversational_local_ai_greetings_status_and_memory(client: TestClient):
    status_resp = client.get("/api/assistant/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["engine"] == "kronos-local-ai"

    greet = client.post("/api/assistant/query", json={"question": "Hola"})
    assert greet.status_code == 200
    gj = greet.json()
    assert gj["intent"] == "greeting"
    assert "hola" in gj["answer"].lower()
    assert len(gj["suggested_followups"]) >= 2

    status_q = client.post("/api/assistant/query", json={"question": "Hola, ¿cómo va la bodega?"})
    assert status_q.status_code == 200
    sj = status_q.json()
    assert sj["intent"] == "warehouse_status"
    assert "24" in sj["answer"]

    thanks = client.post("/api/assistant/query", json={"question": "Gracias"})
    assert thanks.status_code == 200
    assert thanks.json()["intent"] == "thanks_farewell"

    # Memoria conversacional: seguimiento sin repetir el SKU
    t1 = client.post("/api/assistant/query", json={"question": "¿Dónde está VAL-CR-408?"})
    assert t1.status_code == 200
    t2 = client.post(
        "/api/assistant/query",
        json={
            "question": "¿y por qué recomiendas pedirlo?",
            "history": [
                {"role": "user", "text": "¿Dónde está VAL-CR-408?"},
                {"role": "assistant", "text": t1.json()["answer"]},
            ],
        },
    )
    assert t2.status_code == 200
    assert t2.json()["intent"] == "material_detail"
    assert "VAL-CR-408" in t2.json()["referenced_skus"]

    # Base oficial: proveedores, planes D/E y clase B
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    headers = {"Authorization": f"Bearer {adm.json()['token']}"}
    assert client.post("/api/dataset/load-official", headers=headers).status_code == 200

    sup = client.post(
        "/api/assistant/query",
        json={"question": "¿Cómo van las entregas de proveedores y los planes pendientes?"},
    )
    assert sup.status_code == 200
    assert "30.6%" in sup.json()["answer"] or "27" in sup.json()["answer"]

    cls_b = client.post("/api/assistant/query", json={"question": "¿Cómo están los materiales clase B?"})
    assert cls_b.status_code == 200
    assert cls_b.json()["intent"] == "ecopetrol_class"
    assert "20 materiales" in cls_b.json()["answer"]


def test_telegram_config_and_low_stock_alert_dispatch(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    import json as _json
    from app.services import telegram as tg_service

    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)

    init_cfg = client.get("/api/telegram/config")
    assert init_cfg.status_code == 200
    assert init_cfg.json()["configured"] is False

    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    usr = client.post("/api/auth/login", json={"username": "usuario", "password": "12345678"})
    adm_headers = {"Authorization": f"Bearer {adm.json()['token']}"}
    usr_headers = {"Authorization": f"Bearer {usr.json()['token']}"}

    # Rol usuario no puede reconfigurar bot corporativo
    assert (
        client.post(
            "/api/telegram/config",
            headers=usr_headers,
            json={"bot_token": "tok", "chat_id": "123", "enabled": True, "notify_on_warning": True},
        ).status_code
        == 403
    )

    sent_calls: list[dict] = []

    class _FakeResp:
        def __init__(self, body: dict):
            self._raw = _json.dumps(body).encode("utf-8")

        def read(self):
            return self._raw

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=8.0):
        url = req.full_url
        if "getUpdates" in url:
            return _FakeResp(
                {
                    "ok": True,
                    "result": [
                        {
                            "message": {
                                "chat": {"id": 99887766, "first_name": "Bodega", "username": "bodegabot"}
                            }
                        }
                    ],
                }
            )
        if "sendMessage" in url:
            body = _json.loads(req.data.decode("utf-8"))
            sent_calls.append(body)
            return _FakeResp({"ok": True, "result": {"message_id": 42}})
        raise AssertionError(f"Unexpected URL {url}")

    monkeypatch.setattr(tg_service.urlrequest, "urlopen", _fake_urlopen)

    det = client.post(
        "/api/telegram/detect-chat",
        headers=adm_headers,
        json={"bot_token": "7412345678:AAFakeTokenSecret"},
    )
    assert det.status_code == 200
    assert det.json()["ok"] is True
    assert det.json()["chat_id"] == "99887766"

    saved = client.post(
        "/api/telegram/config",
        headers=adm_headers,
        json={
            "bot_token": "7412345678:AAFakeTokenSecret",
            "chat_id": "99887766",
            "enabled": True,
            "notify_on_warning": True,
        },
    )
    assert saved.status_code == 200
    sj = saved.json()
    assert sj["configured"] is True
    assert "AAFakeTokenSecret" not in sj["masked_token"]

    # Un retiro en bodega que baja stock bajo ROP dispara alerta automática a Telegram
    mov = client.post(
        "/api/movements",
        json={
            "material_id": "VAL-CR-408",
            "movement_type": "out",
            "quantity": 1,
            "work_order": "OT-999111",
            "operator": "Operario Prueba",
        },
    )
    assert mov.status_code == 200
    mj = mov.json()
    assert mj["telegram_notified"] is True
    assert len(sent_calls) == 1
    assert "VAL-CR-408" in sent_calls[0]["text"]
    assert "STOCK BAJO" in sent_calls[0]["text"]

    # Envío manual por SKU y resumen de bodega
    man = client.post(
        "/api/telegram/notify-low-stock",
        headers=adm_headers,
        json={"material_id": "VAL-CR-408"},
    )
    assert man.status_code == 200
    assert man.json()["ok"] is True
    assert len(sent_calls) == 2

    summ = client.post(
        "/api/telegram/notify-low-stock",
        headers=adm_headers,
        json={"warehouse": "ALL"},
    )
    assert summ.status_code == 200
    assert summ.json()["ok"] is True
    assert len(sent_calls) == 3


def test_create_material_with_photo_for_admin_and_warehouse_and_category_filter(client: TestClient):
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    usr = client.post("/api/auth/login", json={"username": "usuario", "password": "12345678"})
    assert adm.status_code == 200 and usr.status_code == 200
    adm_h = {"Authorization": f"Bearer {adm.json()['token']}"}
    usr_h = {"Authorization": f"Bearer {usr.json()['token']}"}

    tiny_png_b64 = (
        "data:image/png;base64,"
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
    )

    # Admin crea producto Nuevo Clase B con foto y cantidad instalada 40 (RCA = 4, ref_pp = ceil(30*4/360) = 1)
    r1 = client.post(
        "/api/materials",
        headers=adm_h,
        json={
            "material_id": "MAT-TEST-001",
            "nombre": "Válvula de Alivio Seguridad 3in",
            "categoria": "Válvulas Especiales",
            "unidad_medida": "UND",
            "bodega": "Bodega Central",
            "ubicacion": "PAS-B · FIL-02 · EST-04",
            "ecopetrol_class": "B",
            "tipo_codigo": "Nuevo",
            "cantidad_instalada": 40,
            "horizonte_anios": 1,
            "stock_actual": 2,
            "lead_time_dias": 30,
            "costo_unitario": 8500000,
            "image_data": tiny_png_b64,
        },
    )
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["material"]["material_id"] == "MAT-TEST-001"
    assert d1["material"]["image_data"] == tiny_png_b64
    assert d1["material"]["ref_pp"] == 1
    assert d1["material"]["ref_sm"] == 4
    assert "Válvulas Especiales" in d1["categories"]

    # Bodeguero (usuario) también puede crear un producto nuevo sin pasar SKU (autogenerado)
    r2 = client.post(
        "/api/materials",
        headers=usr_h,
        json={
            "nombre": "Sensor Presión Diferencial",
            "categoria": "Instrumentación",
            "unidad_medida": "UND",
            "bodega": "Bodega Central",
            "ecopetrol_class": "A",
            "tipo_codigo": "Nuevo",
            "cantidad_instalada": 10,
            "stock_actual": 3,
            "lead_time_dias": 20,
            "costo_unitario": 4200000,
        },
    )
    assert r2.status_code == 200
    sku2 = r2.json()["material"]["material_id"]
    assert sku2.startswith("MAT-")

    # Bodeguero actualiza la foto del producto recién creado
    r_photo = client.patch(
        f"/api/materials/{sku2}/photo",
        headers=usr_h,
        json={"image_data": tiny_png_b64},
    )
    assert r_photo.status_code == 200
    assert r_photo.json()["image_data"] == tiny_png_b64

    # Filtro por categoría en dashboard
    dash_cat = client.get("/api/dashboard?category=V%C3%A1lvulas%20Especiales")
    assert dash_cat.status_code == 200
    items = dash_cat.json()["materials"]
    assert len(items) == 1
    assert items[0]["material_id"] == "MAT-TEST-001"

    # Editar producto existente (PUT /api/materials/{sku})
    upd = client.put(
        "/api/materials/MAT-TEST-001",
        headers=adm_h,
        json={
            "nombre": "Válvula de Alivio Seguridad 4in",
            "categoria": "Válvulas Especiales",
            "unidad_medida": "UND",
            "bodega": "Bodega Central",
            "ubicacion": "PAS-C · FIL-01 · EST-02",
            "ecopetrol_class": "B",
            "tipo_codigo": "Nuevo",
            "cantidad_instalada": 40,
            "stock_actual": 5,
            "stock_transito": 2,
            "lead_time_dias": 25,
            "costo_unitario": 9000000,
            "image_data": tiny_png_b64,
        },
    )
    assert upd.status_code == 200
    um = upd.json()["material"]
    assert um["nombre"] == "Válvula de Alivio Seguridad 4in"
    assert um["stock_actual"] == 5
    assert um["stock_transito"] == 2
    assert um["ubicacion"] == "PAS-C · FIL-01 · EST-02"

    # Eliminar producto (DELETE /api/materials/{sku})
    dlt = client.delete("/api/materials/MAT-TEST-001", headers=adm_h)
    assert dlt.status_code == 200
    assert dlt.json()["deleted_sku"] == "MAT-TEST-001"
    assert client.get("/api/materials/MAT-TEST-001").status_code == 404


def test_fontumi_mcp_calls_and_kronos_mcp_endpoint(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    import json as _json
    from app.services import fontumi as fm_service

    monkeypatch.setattr(fm_service, "_read_local_mcp_auth_tokens", lambda: {})
    monkeypatch.delenv("FONTUMI_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("FONTUMI_API_TOKEN", raising=False)
    monkeypatch.delenv("FONTUMI_PHONE_NUMBER", raising=False)

    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    usr = client.post("/api/auth/login", json={"username": "usuario", "password": "12345678"})
    adm_h = {"Authorization": f"Bearer {adm.json()['token']}"}
    usr_h = {"Authorization": f"Bearer {usr.json()['token']}"}

    # Rol bodeguero no puede modificar configuración corporativa ni lanzar llamadas administrativas
    assert (
        client.post(
            "/api/fontumi/config",
            headers=usr_h,
            json={"target_phone": "+573001234567", "enabled": True, "auto_call_on_critical": False},
        ).status_code
        == 403
    )

    mcp_requests: list[dict] = []

    class _FakeResp:
        def __init__(self, body: dict):
            self._raw = _json.dumps(body).encode("utf-8")

        def read(self):
            return self._raw

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=15.0):
        body = _json.loads(req.data.decode("utf-8"))
        mcp_requests.append(body)
        tool = (body.get("params") or {}).get("name")
        if tool == "make-call":
            return _FakeResp(
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "result": {
                        "content": [{"type": "text", "text": _json.dumps({"id": 778899, "status": "initiated"})}],
                        "isError": False,
                    },
                }
            )
        if tool == "list-assistants":
            return _FakeResp(
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "result": {
                        "content": [
                            {
                                "type": "text",
                                "text": _json.dumps(
                                    {"data": [{"id": 24573, "name": "Kronos assistant", "type": "outbound", "mode": "dualplex"}]}
                                ),
                            }
                        ],
                        "isError": False,
                    },
                }
            )
        return _FakeResp({"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "text", "text": "[]"}], "isError": False}})

    monkeypatch.setattr(fm_service.urlrequest, "urlopen", _fake_urlopen)

    saved = client.post(
        "/api/fontumi/config",
        headers=adm_h,
        json={
            "access_token": "tok_secret_fontumi_123456",
            "assistant_id": 24573,
            "assistant_name": "Kronos assistant",
            "target_phone": "3005559876",
            "enabled": True,
            "auto_call_on_critical": True,
        },
    )
    assert saved.status_code == 200
    sj = saved.json()
    assert sj["configured"] is True
    assert sj["target_phone"] == "+573005559876"
    assert "123456" not in sj["masked_token"]

    assts = client.get("/api/fontumi/assistants", headers=adm_h)
    assert assts.status_code == 200
    assert assts.json()[0]["id"] == 24573

    dash = client.get("/api/dashboard").json()
    first_sku = dash["materials"][0]["material_id"]

    call_res = client.post(
        "/api/fontumi/call",
        headers=adm_h,
        json={"material_id": first_sku},
    )
    assert call_res.status_code == 200
    cj = call_res.json()
    assert cj["ok"] is True
    assert cj["call_id"] == 778899
    assert cj["phone_number"] == "+573005559876"
    assert cj["variables"]["sku"] == first_sku
    assert any((r.get("params") or {}).get("name") == "make-call" for r in mcp_requests)

    # Servidor MCP entrante KRONOS para consultas desde Fontumi durante llamada
    init_mcp = client.post("/api/kronos-mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert init_mcp.status_code == 200
    assert init_mcp.json()["result"]["serverInfo"]["name"] == "KRONOS MRO Ecopetrol"

    tools_mcp = client.post("/api/kronos-mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    assert tools_mcp.status_code == 200
    tool_names = [t["name"] for t in tools_mcp.json()["result"]["tools"]]
    assert "get-critical-materials" in tool_names
    assert "acknowledge-alert" in tool_names

    crit_mcp = client.post(
        "/api/kronos-mcp",
        json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "get-critical-materials", "arguments": {"limit": 3}}},
    )
    assert crit_mcp.status_code == 200
    assert crit_mcp.json()["result"]["isError"] is False


def test_operational_graph_whatif_cascade_and_audit(client: TestClient):
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    usr = client.post("/api/auth/login", json={"username": "usuario", "password": "12345678"})
    adm_h = {"Authorization": f"Bearer {adm.json()['token']}"}
    usr_h = {"Authorization": f"Bearer {usr.json()['token']}"}

    # Crear tubería + tornillos para verificar correlación automática y manual sin estimaciones de dinero
    c1 = client.post(
        "/api/materials",
        headers=adm_h,
        json={
            "material_id": "MAT-TUB-01",
            "nombre": "Tubería acero inoxidable 4 pulgadas",
            "categoria": "Tuberías",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "stock_actual": 3,
            "lead_time_dias": 20,
            "costo_unitario": 1200000,
        },
    )
    assert c1.status_code == 200

    c2 = client.post(
        "/api/materials",
        headers=adm_h,
        json={
            "material_id": "MAT-TOR-01",
            "nombre": "Tornillos hexagonales 1/2 pulgada",
            "categoria": "Fijación",
            "unidad_medida": "UND",
            "bodega": "Refinería Cartagena · B-02",
            "stock_actual": 6,
            "lead_time_dias": 10,
            "costo_unitario": 15000,
        },
    )
    assert c2.status_code == 200

    g = client.get("/api/graph?focus_sku=MAT-TUB-01")
    assert g.status_code == 200
    gd = g.json()
    assert gd["compute_ms"] < 500
    assert "frozen_capital_cop" not in gd["summary"]
    assert "duplicate_savings_cop" not in gd["summary"]
    assert gd["summary"]["total_correlations"] >= 1
    assert any(
        e["source_sku"] == "MAT-TUB-01" and e["target_sku"] == "MAT-TOR-01"
        for e in gd["edges"]
    )

    # Usuario bodeguero no puede crear correlaciones
    assert (
        client.post(
            "/api/graph/correlations",
            headers=usr_h,
            json={"source_sku": "MAT-TUB-01", "target_sku": "MAT-TOR-01", "required_qty": 8},
        ).status_code
        == 403
    )

    # Admin crea/actualiza correlación manual (8 tornillos por tubería)
    corr_res = client.post(
        "/api/graph/correlations",
        headers=adm_h,
        json={
            "source_sku": "MAT-TUB-01",
            "target_sku": "MAT-TOR-01",
            "relation_type": "MONTAJE_CONJUNTO",
            "required_qty": 8,
            "note": "Tornillería de brida para montaje de tubería",
        },
    )
    assert corr_res.status_code == 200
    corr_id = corr_res.json()["correlation"]["corr_id"]

    # Simulador de montaje (2 tuberías x 8 tornillos = 16 req, stock 6 -> kit bloqueado)
    wi = client.post(
        "/api/graph/what-if",
        json={
            "delay_days": 15,
            "mount_qty": 2,
            "focus_sku": "MAT-TUB-01",
            "warehouse": "ALL",
        },
    )
    assert wi.status_code == 200
    wid = wi.json()
    assert wid["compute_ms"] < 500
    assert "budget_used_cop" not in wid["deltas"]
    assert wid["deltas"]["blocked_kits_count"] == 1
    assert wid["blocked_kits"][0]["dependencies"][0]["missing_qty"] == 10

    # Simulación de bloqueo/indisponibilidad desde tornillos afecta a tubería
    cf_sku = client.post("/api/graph/simulate-failure", json={"node_id": "SKU_MAT-TOR-01"})
    assert cf_sku.status_code == 200
    cfd = cf_sku.json()
    assert "loss_per_hour_cop" not in cfd
    assert cfd["blocked_materials_count"] >= 1
    assert len(cfd["domino_steps"]) >= 1

    # Asistente IA responde sobre correlaciones y no muestra capital inmovilizado
    corr_chat = client.post(
        "/api/assistant/query",
        json={"question": "¿Qué materiales están correlacionados con MAT-TUB-01?"},
    )
    assert corr_chat.status_code == 200
    assert "MAT-TOR-01" in corr_chat.json()["referenced_skus"]

    status_chat = client.post("/api/assistant/query", json={"question": "¿Cómo va la bodega hoy?"})
    assert status_chat.status_code == 200
    joined_status = status_chat.json()["answer"] + " " + " ".join(status_chat.json()["bullets"])
    assert "Capital inmovilizado" not in joined_status
    assert "Riesgo parada evitado" not in joined_status

    # Eliminar correlación manual
    del_corr = client.delete(f"/api/graph/correlations/{corr_id}", headers=adm_h)
    assert del_corr.status_code == 200

    # Auditoría Human-in-the-Loop
    assert (
        client.post(
            "/api/graph/audit-decision",
            headers=usr_h,
            json={"scenario_type": "WHAT_IF", "human_decision": "NO_AUTORIZADO"},
        ).status_code
        == 403
    )
    aud = client.post(
        "/api/graph/audit-decision",
        headers=adm_h,
        json={"scenario_type": "WHAT_IF", "responsible_user": "Planificador", "human_decision": "REPONER_TORNILLERIA"},
    )
    assert aud.status_code == 200
    assert aud.json()["sim_id"] >= 1


def test_graph_cascade_highlights_multiple_visible_edges(client: TestClient):
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    adm_h = {"Authorization": f"Bearer {adm.json()['token']}"}

    # Crear cadena Padre -> Medio -> Hijo + Hijo2 para probar BFS bidireccional y deduplicación
    for sku, name, cat, stock in [
        ("MAT-CAD-A", "Bomba Centrífuga Principal", "Bombas", 4),
        ("MAT-CAD-B", "Sello Mecánico Intermedio", "Sellos", 5),
        ("MAT-CAD-C", "O-Ring Viton 2in", "Sellos", 1),
        ("MAT-CAD-D", "Perno Anclaje M16", "Fijación", 2),
    ]:
        r = client.post(
            "/api/materials",
            headers=adm_h,
            json={
                "material_id": sku,
                "nombre": name,
                "categoria": cat,
                "unidad_medida": "UND",
                "bodega": "Bodega Central",
                "stock_actual": stock,
                "lead_time_dias": 15,
                "costo_unitario": 500000,
            },
        )
        assert r.status_code == 200

    for src, dst, qty in [
        ("MAT-CAD-A", "MAT-CAD-B", 1),
        ("MAT-CAD-B", "MAT-CAD-C", 3),
        ("MAT-CAD-B", "MAT-CAD-D", 4),
    ]:
        cr = client.post(
            "/api/graph/correlations",
            headers=adm_h,
            json={
                "source_sku": src,
                "target_sku": dst,
                "relation_type": "MONTAJE_CONJUNTO",
                "required_qty": qty,
            },
        )
        assert cr.status_code == 200

    g = client.get("/api/graph?focus_sku=MAT-CAD-B").json()
    shown_edge_ids = {e["id"] for e in g["edges"]}

    # Simular desde el nodo raíz A debe propagar 2 saltos hacia abajo (A->B, B->C, B->D) sin duplicados
    sim_a = client.post("/api/graph/simulate-failure", json={"node_id": "SKU_MAT-CAD-A"})
    assert sim_a.status_code == 200
    sa = sim_a.json()
    hi_a = sa["highlighted_edges"]
    assert len(hi_a) == len(set(hi_a))
    vis_a = [eid for eid in hi_a if eid in shown_edge_ids]
    assert len(vis_a) >= 3

    # Simular desde nodo intermedio B debe propagar arriba (A->B) y abajo (B->C, B->D)
    sim_b = client.post("/api/graph/simulate-failure", json={"node_id": "SKU_MAT-CAD-B"})
    assert sim_b.status_code == 200
    sb = sim_b.json()
    hi_b = sb["highlighted_edges"]
    assert len(hi_b) == len(set(hi_b))
    vis_b = [eid for eid in hi_b if eid in shown_edge_ids]
    assert len(vis_b) >= 3
    assert sb["blocked_materials_count"] >= 1
    assert sb["missing_dependencies_count"] >= 2


def test_shared_db_across_roles_and_blob_sync(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path
):
    from app.services import blob_sync

    # Bodeguero crea producto y el Admin lo ve de inmediato en la misma base compartida
    usr = client.post("/api/auth/login", json={"username": "usuario", "password": "12345678"})
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    usr_h = {"Authorization": f"Bearer {usr.json()['token']}"}
    adm_h = {"Authorization": f"Bearer {adm.json()['token']}"}

    created = client.post(
        "/api/materials",
        headers=usr_h,
        json={
            "material_id": "MAT-SYNC-901",
            "nombre": "Pimpina Aceite Lubricante 20L",
            "categoria": "Lubricantes y Aceites",
            "unidad_medida": "LT",
            "bodega": "Bodega Central",
            "ubicacion": "PAS-A · FIL-01 · EST-01",
            "ecopetrol_class": "B",
            "tipo_codigo": "Nuevo",
            "cantidad_instalada": 10,
            "stock_actual": 2,
            "lead_time_dias": 15,
            "costo_unitario": 350000,
        },
    )
    assert created.status_code == 200

    dash_adm = client.get("/api/dashboard", headers=adm_h)
    assert dash_adm.status_code == 200
    ids = {m["material_id"] for m in dash_adm.json()["materials"]}
    assert "MAT-SYNC-901" in ids

    # Verificar helpers de URL Blob privada
    assert (
        blob_sync._private_blob_url("vercel_blob_rw_store6p4hrbngtdmrn3cl_secret123")
        == "https://store6p4hrbngtdmrn3cl.private.blob.vercel-storage.com/kronos-repuestos.db"
    )
    db_file = tmp_path / "sync_test.db"
    import sqlite3 as _sq

    c = _sq.connect(str(db_file))
    c.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    c.commit()
    c.close()

    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_storeabc123_secret")
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setattr(blob_sync, "_LAST_ETAG", "")
    monkeypatch.setattr(blob_sync, "_LAST_PULL_TS", 0.0)

    uploaded_bytes: list[bytes] = []

    class _FakeResp:
        def __init__(self, content: bytes = b"", etag: str = '"etag1"'):
            self._content = content
            self.headers = {"ETag": etag}

        def read(self):
            return self._content

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=8.0):
        if req.get_method() == "PUT":
            assert req.full_url == "https://vercel.com/api/blob/?pathname=kronos-repuestos.db"
            hdrs = {k.lower(): v for k, v in req.header_items()}
            assert hdrs.get("x-vercel-blob-access") == "private"
            assert hdrs.get("x-vercel-blob-store-id") == "storeabc123"
            assert hdrs.get("x-api-version") == "13"
            uploaded_bytes.append(req.data)
            return _FakeResp(content=b'{"url":"https://storeabc123.private.blob.vercel-storage.com/kronos-repuestos.db","etag":"\\"etag1\\""}')
        assert "cache=0" in req.full_url
        return _FakeResp(content=uploaded_bytes[-1], etag='"etag1"')

    monkeypatch.setattr(blob_sync.urlrequest, "urlopen", _fake_urlopen)
    assert blob_sync.push_db_to_blob(db_file) is True
    assert len(uploaded_bytes) == 1
    db_file.unlink()
    assert blob_sync.pull_db_from_blob(db_file, force=True) is True
    assert db_file.exists()


def test_newly_created_material_by_admin_appears_first_and_no_cache(client: TestClient):
    adm = client.post("/api/auth/login", json={"username": "admin", "password": "12345678"})
    assert adm.status_code == 200
    adm_h = {"Authorization": f"Bearer {adm.json()['token']}"}

    r1 = client.post(
        "/api/materials",
        headers=adm_h,
        json={
            "material_id": "MAT-NEW-TOP-1",
            "nombre": "Sierra Mecánica Saludable",
            "categoria": "Instrumentación",
            "unidad_medida": "UND",
            "bodega": "Bodega Central",
            "ecopetrol_class": "B",
            "tipo_codigo": "Nuevo",
            "cantidad_instalada": 4,
            "stock_actual": 20,
            "lead_time_dias": 15,
            "costo_unitario": 450000,
        },
    )
    assert r1.status_code == 200
    m1 = r1.json()["material"]
    assert m1["status"] == "ok"
    assert m1["created_at"] != ""

    r2 = client.post(
        "/api/materials",
        headers=adm_h,
        json={
            "material_id": "MAT-NEW-TOP-2",
            "nombre": "Brida Inoxidable Nueva",
            "categoria": "Mecánico",
            "unidad_medida": "UND",
            "bodega": "Bodega Central",
            "ecopetrol_class": "A",
            "tipo_codigo": "Nuevo",
            "cantidad_instalada": 6,
            "stock_actual": 30,
            "lead_time_dias": 10,
            "costo_unitario": 250000,
        },
    )
    assert r2.status_code == 200

    dash = client.get("/api/dashboard?warehouse=ALL&status=all", headers=adm_h)
    assert dash.status_code == 200
    assert "no-store" in dash.headers.get("cache-control", "").lower()
    mats = dash.json()["materials"]
    assert mats[0]["material_id"] == "MAT-NEW-TOP-2"
    assert mats[1]["material_id"] == "MAT-NEW-TOP-1"


def test_blob_sync_immediate_cross_request_refresh_and_error_safety(
    monkeypatch: pytest.MonkeyPatch, tmp_path
):
    import sqlite3 as _sq
    from urllib import error as _urlerr
    from app.services import blob_sync

    db_file = tmp_path / "cross_req.db"
    c = _sq.connect(str(db_file))
    c.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    c.execute("INSERT INTO t (id) VALUES (1)")
    c.commit()
    c.close()
    payload_v1 = db_file.read_bytes()

    c = _sq.connect(str(db_file))
    c.execute("INSERT INTO t (id) VALUES (2)")
    c.commit()
    c.close()
    payload_v2 = db_file.read_bytes()
    db_file.write_bytes(payload_v1)

    monkeypatch.setenv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_storeabc123_secret")
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setattr(blob_sync, "_LAST_ETAG", '"etag1"')

    state = {"etag": '"etag2"', "payload": payload_v2, "gets": 0, "mode": "ok"}

    class _FakeResp:
        def __init__(self, content: bytes, etag: str):
            self._content = content
            self.headers = {"ETag": etag}

        def read(self):
            return self._content

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout=8.0):
        state["gets"] += 1
        if state["mode"] == "404":
            raise _urlerr.HTTPError(req.full_url, 404, "Not Found", {}, None)
        if state["mode"] == "500":
            raise _urlerr.HTTPError(req.full_url, 500, "Server Error", {}, None)
        return _FakeResp(state["payload"], state["etag"])

    monkeypatch.setattr(blob_sync.urlrequest, "urlopen", _fake_urlopen)

    tok = blob_sync.begin_request_sync_scope()
    try:
        # En un nuevo request HTTP debe consultar de inmediato sin cooldown de 1s
        assert blob_sync.pull_db_from_blob(db_file) is True
        # Dentro del mismo request HTTP no debe repetir GET
        assert blob_sync.pull_db_from_blob(db_file) is False
        assert state["gets"] == 1
        assert blob_sync.last_pull_confirmed_missing() is False
    finally:
        blob_sync.end_request_sync_scope(tok)

    # Un 500 NO debe marcar Blob como inexistente (404)
    state["mode"] = "500"
    tok = blob_sync.begin_request_sync_scope()
    try:
        assert blob_sync.pull_db_from_blob(db_file) is False
        assert blob_sync.last_pull_confirmed_missing() is False
    finally:
        blob_sync.end_request_sync_scope(tok)

    # Un 404 sí confirma que Blob no existe aún
    state["mode"] = "404"
    tok = blob_sync.begin_request_sync_scope()
    try:
        assert blob_sync.pull_db_from_blob(db_file) is False
        assert blob_sync.last_pull_confirmed_missing() is True
    finally:
        blob_sync.end_request_sync_scope(tok)

import pytest
from models.user import User
from models.task import TaskScope


@pytest.mark.asyncio
async def test_widget_token_lifecycle_and_crud(authenticated_client, test_user: User, test_user_b: User):
    client_a = await authenticated_client(test_user)
    client_b = await authenticated_client(test_user_b)

    # 1. Generate scoped widget token
    rot_res = await client_a.post("/tasks/widget-token/rotate")
    assert rot_res.status_code == 200
    token = rot_res.json()["token"]
    assert token and len(token) >= 16

    headers = {"X-Widget-Token": token}

    # 2. Invalid token rejected
    bad_res = await client_a.get("/tasks/widget-feed", headers={"X-Widget-Token": "bad_token_1234567890"})
    assert bad_res.status_code == 401

    # 3. Create task via widget header
    create_res = await client_a.post(
        "/tasks/widget-tasks",
        json={"title": "Widget test task", "scope": "DAILY", "priority": "HIGH"},
        headers=headers,
    )
    assert create_res.status_code == 201
    created = create_res.json()
    task_id = created["id"]
    assert created["title"] == "Widget test task"
    assert created["priority"] == "HIGH"
    assert created["is_done"] is False

    # 4. Feed returns it with accurate scope counts
    feed_res = await client_a.get("/tasks/widget-feed?scope=DAILY", headers=headers)
    assert feed_res.status_code == 200
    feed = feed_res.json()
    assert feed["scope"] == "DAILY"
    assert feed["counts"]["daily"] >= 1
    assert any(t["id"] == task_id for t in feed["tasks"])

    # 5. Query param auth also works (backward compatible with KWGT)
    qp_res = await client_a.get(f"/tasks/widget-feed?token={token}&scope=DAILY")
    assert qp_res.status_code == 200

    # 6. Toggle completion directly from widget
    tog_res = await client_a.patch(
        f"/tasks/widget-tasks/{task_id}/toggle",
        json={"is_done": True},
        headers=headers,
    )
    assert tog_res.status_code == 200
    assert tog_res.json()["is_done"] is True

    # 7. Edit title & move scope to WEEKLY
    edit_res = await client_a.patch(
        f"/tasks/widget-tasks/{task_id}",
        json={"title": "Widget edited task", "scope": "WEEKLY", "priority": "LOW"},
        headers=headers,
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["title"] == "Widget edited task"
    assert edit_res.json()["scope"] == "WEEKLY"
    assert edit_res.json()["priority"] == "LOW"

    # 8. Cross-user widget token cannot touch User A's task
    rot_b = await client_b.post("/tasks/widget-token/rotate")
    headers_b = {"X-Widget-Token": rot_b.json()["token"]}
    cross_del = await client_b.delete(f"/tasks/widget-tasks/{task_id}", headers=headers_b)
    assert cross_del.status_code == 403

    # 9. Delete via User A's widget token
    del_res = await client_a.delete(f"/tasks/widget-tasks/{task_id}", headers=headers)
    assert del_res.status_code == 204

    # 10. Revoking token immediately blocks access (re-auth as User A since client_b overrides dependency)
    client_a = await authenticated_client(test_user)
    rev_res = await client_a.delete("/tasks/widget-token")
    assert rev_res.status_code == 204
    after_rev = await client_a.get("/tasks/widget-feed", headers=headers)
    assert after_rev.status_code == 401

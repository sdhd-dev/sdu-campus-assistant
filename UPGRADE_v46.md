# SDU Campus Assistant v46 – Room descriptions and H faculty

- Block H has the label **MDE Faculty** on the 2D map and in its information card.
- The generic block orientation warning is replaced by block details and a room selection hint.
- In the classroom information card select **Suggest description**. Submitted descriptions are private until reviewed.
- Django Admin > Room description suggestions > Approve and publish selected descriptions publishes them into room descriptions. Rejection is also available.
- Rooms with no inventory record require the existing `seed_3d_rooms` command first.

After replacing project files, stop Django, then run:

```cmd
.venv\Scripts\python.exe backend\manage.py migrate
.venv\Scripts\python.exe backend\manage.py update_campus_details
.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8000
```

Run React as before. Admin must review submitted descriptions at http://127.0.0.1:8000/admin/ .

New descriptions are user submissions, not independently verified facts. Do not publish unverified sensitive details.

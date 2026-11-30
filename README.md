# Maydonband

## Local setup

Requires Python 3.10 or later.

```powershell
python -m pip install -r requirements.txt
$env:FLASK_SECRET_KEY = [guid]::NewGuid().ToString()
python -m flask --app app create-admin
python app.py
```

`create-admin` asks for the administrator's name, login, and password in the terminal. It creates the only administrator account; public registration always creates a guest account. Do not share the administrator password.

Open `http://127.0.0.1:5000`. Guest users can enter without registering, browse fields, and send booking requests. Guest sessions and registered accounts are isolated from one another. The admin APIs check the role stored in SQLite on the server.

The SQLite database is created under `instance/`. To share the site over the internet, deploy the Flask app with a persistent database and set a stable `FLASK_SECRET_KEY` in the hosting provider's environment settings. Do not expose the local development server as a production service.

## Tests

```powershell
python -m unittest discover -s tests
```

FROM python:3.12-slim

WORKDIR /app

RUN pip install --no-cache-dir \
    "fastapi>=0.115.0" \
    "uvicorn[standard]>=0.30.0" \
    "sqlalchemy>=2.0.30" \
    "psycopg[binary]>=3.2.0" \
    "pydantic>=2.7.0" \
    "pydantic-settings>=2.2.0" \
    "numpy>=2.0.0" \
    "scikit-learn>=1.5.0"

COPY app ./app
COPY pyproject.toml ./pyproject.toml

ENV PYTHONPATH=/app
EXPOSE 8000

CMD ["sh", "-c", "python -m app.db.ingest && uvicorn app.main:app --host 0.0.0.0 --port 8000"]

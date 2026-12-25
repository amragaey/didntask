FROM python:3.13-slim
WORKDIR /srv/library
RUN pip install --no-cache-dir "psycopg[binary]>=3.2,<4"
COPY api.py .
EXPOSE 8000
CMD ["python", "api.py"]

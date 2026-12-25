FROM node:24-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-package-lock
COPY server.mjs ./
EXPOSE 3000
CMD ["node", "server.mjs"]

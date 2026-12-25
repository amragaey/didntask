FROM node:24-alpine
WORKDIR /srv/bookings
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
EXPOSE 3000
CMD ["node", "server.js"]

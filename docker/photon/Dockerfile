# Photon address search (OpenStreetMap), https://github.com/komoot/photon
FROM eclipse-temurin:21-jre
ARG PHOTON_VERSION=1.3.0
RUN apt-get update && apt-get install -y --no-install-recommends zstd && rm -rf /var/lib/apt/lists/*
ADD https://github.com/komoot/photon/releases/download/${PHOTON_VERSION}/photon-${PHOTON_VERSION}.jar /photon/photon.jar
WORKDIR /data
EXPOSE 2322
CMD ["java", "-Xmx2g", "-jar", "/photon/photon.jar", "serve", "-data-dir", "/data", "-listen-ip", "0.0.0.0"]

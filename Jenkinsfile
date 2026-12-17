pipeline {
    agent { label 'smartlogix-linux' }
    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timeout(time: 30, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '10'))
    }
    environment {
        CI = 'true'
        RUN_MYSQL = 'no'
        DB_ENGINE = 'sqlite'
    }
    stages {
        stage('Checkout') {
            steps {
                deleteDir()
                checkout scm
                script {
                    env.IMAGE_TAG = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                }
            }
        }
        stage('Dependencies') {
            steps {
                sh 'node --version && docker compose version && npm ci --no-audit --no-fund'
            }
        }
        stage('Unit, API and React tests') {
            steps { sh 'npm test' }
        }
        stage('Build images') {
            steps {
                sh '''
                    set -eu
                    docker build -f backend/Dockerfile -t "smartlogix-api:$IMAGE_TAG" .
                    docker build -f frontend/Dockerfile -t "smartlogix-web:$IMAGE_TAG" .
                '''
            }
        }
        stage('MySQL migration and smoke test') {
            steps { sh 'bash ci/smoke.sh' }
        }
    }
    post {
        always { deleteDir() }
    }
}

import express from "express";
import http, { createServer } from "http";
import { Server, Socket } from "socket.io";
import path from "path";

interface IUser {
    id: string;
    socketId: string;
    username?: string;
}

interface IMessage {
    text: string;
    userId: string;
    timestamp: number;
}

class WSServer {
    private app: express.Application;
    private server: http.Server;
    private port: number;
    private io: Server;
    private connectedUsers: Map<string, IUser>;

    constructor(port: number) {
        this.port = port;
        this.app = express();
        this.server = createServer(this.app);

        this.io = new Server(this.server, {
            cors: {
                origin: "*",
                methods: ["GET", "POST"],
            },
            connectionStateRecovery: {
                maxDisconnectionDuration: 2 * 60 * 1000,
                skipMiddlewares: true,
            }
        })

        this.connectedUsers = new Map();

        this.setupExpress();
        this.setupSocket();
        this.startServer();
    }

    private setupExpress() {
        this.app.use(express.json());
        this.app.use(express.static(path.join(__dirname, '../public')));

        this.app.get('/', (_req, res) => {
            res.sendFile(path.join(__dirname, '../public/index.html'));
        });

        this.app.get('/health', (req, res) => {
            res.json({ 
                status: 'OK', 
                connections: this.connectedUsers.size,
                users: Array.from(this.connectedUsers.values())
            });
        });

        this.app.post('/api/broadcast', (req, res) => {
            const { message } = req.body;
      
            if (!message) {
                return res.status(400).json({ error: 'Message is required' });
            }

            this.io.emit('chat_message', {
                text: message,
                userId: 'server',
                timestamp: Date.now(),
                isSystem: true
            });

            res.json({ success: true, message: 'Message broadcasted' });
        });
    }

    private setupSocket() {
        console.log('🚀 Socket.IO сервер настроен');

        this.io.on('connection', (socket: Socket) => {
            console.log(`✅ Новое подключение: ${socket.id}`);

            const userId = this.generateUserId();

            this.connectedUsers.set(socket.id, {
                id: userId,
                socketId: socket.id,
            })

            socket.emit('welcome', {
                message: 'Добро пожаловать в чат!',
                yourId: userId,
                usersOnline: this.connectedUsers.size
            });

            socket.broadcast.emit('user_joined', {
                userId: userId,
                usersOnline: this.connectedUsers.size,
                timestamp: Date.now()
            });

            this.io.emit('users_online_update', {
                count: this.connectedUsers.size
            });

            socket.on('chat_message', (data: { text: string }) => {
                console.log(`💬 Сообщение от ${userId}: ${data.text}`);
        
                const chatMessage: IMessage = {
                    text: data.text,
                    userId: userId,
                    timestamp: Date.now()
                };

                this.io.emit('chat_message', chatMessage);
            });


            socket.on('join_room', (room: string) => {
                socket.join(room);
                console.log(`🚪 Пользователь ${userId} присоединился к комнате: ${room}`);
                socket.to(room).emit('user_joined_room', {
                    userId: userId,
                    room: room
                });
            });

            socket.on('leave_room', (room: string) => {
                socket.leave(room);
                console.log(`🚪 Пользователь ${userId} покинул комнату: ${room}`);
            });

            socket.on('room_message', (data: { room: string; text: string }) => {
                socket.to(data.room).emit('room_message', {
                    text: data.text,
                    userId: userId,
                    timestamp: Date.now(),
                    room: data.room
                });
            });

            socket.on('disconnect', (reason) => {
                console.log(`❌ Отключение: ${socket.id}, причина: ${reason}`);
                
                const user = this.connectedUsers.get(socket.id);
                if (user) {
                    socket.broadcast.emit('user_left', {
                        userId: user.id,
                        usersOnline: this.connectedUsers.size - 1,
                        timestamp: Date.now()
                    });

                    this.connectedUsers.delete(socket.id);

                    this.io.emit('users_online_update', {
                        count: this.connectedUsers.size
                    });
                }
            });

            socket.on('ping', () => {
                socket.emit('pong', { timestamp: Date.now() });
            });

            socket.on('error', (error) => {
                console.error(`❌ Ошибка у socket ${socket.id}:`, error);
            });

            this.io.on('error', (error) => {
                console.error('❌ Ошибка Socket.IO:', error);
            });
        })
    }

    private generateUserId(): string {
        return `user_${Math.random().toString(36).substring(2, 9)}`;
    }

    private startServer(): void {
        this.server.listen(this.port, () => {
            console.log(`🚀 Сервер запущен на http://localhost:${this.port}`);
            console.log(`🔌 Socket.IO сервер готов к подключениям`);
        });
    }
}

const PORT = process.env.PORT || 8080;
new WSServer(Number(PORT));
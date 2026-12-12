import { Repository } from './repository.js';

declare function Injectable(): ClassDecorator;
declare function Module(data: object): ClassDecorator;

@Injectable()
export class Service {
  constructor(readonly repository: Repository) {}
}

@Module({})
export class AppModule {}
